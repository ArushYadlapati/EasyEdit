import { describe, expect, it } from "vitest";
import { rampSelection, removeRamp } from "@/lib/editor/actions";
import { RAMPS, SPEED_MAX, SPEED_MIN, fitSpeedOps, rampOps, removeRampOps, speedKeyOps } from "@/lib/editor/speed";
import { applyOps, fitsMedia, prepareOps, sourceRange, type Keyframe, type MediaClip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { footage, speedAt } from "@/lib/timeline/time-map";
import { makeStore, noticesOf, sampleDoc, video } from "./fixtures";

// v1: c1 0–90 (file frames 30–120), then c2 right after it, then a gap, then c3.
function row(extra: Record<string, unknown> = {}): TimelineDoc {
  const d = sampleDoc();
  d.tracks[0].clips = [video("c1", 0, 90, { in: 30, ...extra }), video("c2", 90, 30), video("c3", 200, 30)];
  return d;
}
const clipOf = (d: TimelineDoc, id = "c1") => d.tracks[0].clips.find((c) => c.id === id) as MediaClip;
function ramped(d: TimelineDoc, rampId: (typeof RAMPS)[number]["id"], clipId = "c1") {
  const made = rampOps(d, clipId, rampId);
  if (!made.ok) throw new Error(made.why);
  const applied = applyOps(d, prepareOps(made.ops));
  return { made, doc: applied.doc, inverse: applied.inverse, clip: clipOf(applied.doc, clipId) };
}
const speedKeysOf = (clip: MediaClip) => clip.keyframes!.speed!;
// The row after a ramp is undone: the clip as it was, with an empty list where its speed keyframes were.
const unkeyed = () => row({ keyframes: { speed: [] } });

describe("the ramps", () => {
  it("each has a name in plain words, a sentence, and speeds a clip can be set to all the way through", () => {
    expect(RAMPS.map((r) => r.label)).toEqual(["Speed up", "Slow down", "Fast, slow, fast", "Slow-motion moment", "Fast start", "Fast finish"]);
    for (const ramp of RAMPS) {
      expect(ramp.says.length).toBeGreaterThan(10);
      for (let p = 0; p <= 1; p += 0.05) {
        expect(ramp.at(p)).toBeGreaterThanOrEqual(SPEED_MIN);
        expect(ramp.at(p)).toBeLessThanOrEqual(SPEED_MAX);
      }
      // Its keyframes go where its speed turns, from the first frame of the footage to the last.
      expect(ramp.points[0]).toBe(0);
      expect(ramp.points.at(-1)).toBe(1);
      expect([...ramp.points].sort((a, b) => a - b)).toEqual(ramp.points);
    }
    const at = (id: string, p: number) => Number(RAMPS.find((r) => r.id === id)!.at(p).toFixed(2));
    expect([at("speed_up", 0), at("speed_up", 1), at("slow_down", 1), at("hero", 0.5), at("hero", 0), at("bullet", 0.5), at("bullet", 0.1), at("flash_in", 0), at("flash_in", 0.5), at("flash_out", 1)]).toEqual([1, 3, 0.33, 0.4, 2.5, 0.25, 1, 4, 1, 4]);
  });
});

describe("a speed ramp on a clip", () => {
  it("keys the speed of the one clip, which stays one clip and plays the same footage start to end", () => {
    const { clip, made, doc } = ramped(row(), "slow_down");
    expect(made.clipIds).toEqual(["c1"]);
    expect(doc.tracks[0].clips.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
    expect(speedKeysOf(clip)).toEqual([
      { at: 0, value: 1, ease: "ease_in_out" },
      { at: 135, value: 0.33 }, // 90 frames of footage at the mean of 1 and 0.33
    ]);
    // Its own speed is as it was, and waits; it still starts on frame 30 of its file and ends on frame 120.
    expect(clip).toMatchObject({ start: 0, in: 30, speed: 1 });
    expect(sourceRange(clip)).toEqual({ from: 30, to: 120 });
    expect(fitsMedia(clip, 120)).toBe(true);
    // From as recorded to a third of the speed, a mean of two thirds: half as long again.
    expect(clip.duration).toBe(135);
  });
  it("plays every one of the six over the clip's own footage, at speeds a clip may have, never past its last frame", () => {
    for (const ramp of RAMPS) {
      for (const extra of [{}, { speed: 2, in: 0, duration: 60 }, { speed: 0.5, duration: 80 }]) {
        const before = clipOf(row(extra));
        const { clip } = ramped(row(extra), ramp.id);
        const used = sourceRange(before).to - before.in;
        const keys = speedKeysOf(clip);
        // As much of its footage as whole frames of the clip can play, and never a frame of the file more: one more
        // frame of the clip, at the speed it ends on, would pass the last frame it had.
        const usedNow = sourceRange(clip).to - clip.in;
        expect(usedNow, `${ramp.id} ${JSON.stringify(extra)}`).toBeLessThanOrEqual(used);
        expect(usedNow).toBeGreaterThan(used - keys.at(-1)!.value - 1);
        expect(fitsMedia(clip, before.in + used)).toBe(true);
        expect(keys).toHaveLength(ramp.points.length);
        expect(keys[0].at).toBe(0);
        // The clip ends within a frame or two of its last keyframe.
        expect(Math.abs(keys.at(-1)!.at - clip.duration)).toBeLessThanOrEqual(2);
        for (const key of keys) {
          expect(key.value).toBeGreaterThanOrEqual(SPEED_MIN);
          expect(key.value).toBeLessThanOrEqual(SPEED_MAX);
          expect(Number(key.value.toFixed(2))).toBe(key.value);
        }
        // The speed at each keyframe is the clip's own times the ramp's there, and each keyframe sits where the clip
        // has played that share of its footage.
        ramp.points.forEach((p, i) => {
          expect(Math.abs(keys[i].value - before.speed * ramp.at(p))).toBeLessThanOrEqual(0.005 + 1e-9);
          expect(Math.abs(footage(clip, 0, keys[i].at) - p * used)).toBeLessThan(keys[i].value + 0.6 * ramp.points.length);
        });
      }
    }
  });
  it("is slow in the middle of a slow-motion moment and as recorded either side", () => {
    const { clip } = ramped(row(), "bullet");
    expect(speedKeysOf(clip).map((k) => k.value)).toEqual([1, 1, 0.25, 0.25, 1, 1]);
    expect(speedKeysOf(clip).map((k) => k.ease)).toEqual([undefined, "ease_in_out", undefined, "ease_in_out", undefined, undefined]);
    const middle = Math.round(clip.duration / 2);
    expect(speedAt(clip, middle)).toBe(0.25);
    expect(speedAt(clip, 2)).toBe(1);
    expect(speedAt(clip, clip.duration - 2)).toBe(1);
    // The fifth of the footage in the middle lasts four times as long as it did.
    const [, , slowFrom, slowTo] = speedKeysOf(clip).map((k) => k.at);
    expect(slowTo - slowFrom).toBe(72);
  });
  it("moves what follows on the track by how much longer or shorter the clip became, and undoes whole", () => {
    const slow = ramped(row(), "slow_down");
    const end = slow.clip.start + slow.clip.duration;
    expect(end).toBeGreaterThan(90);
    const others = (d: TimelineDoc) => ["c2", "c3"].map((id) => clipOf(d, id).start);
    expect(others(slow.doc)).toEqual([end, 200 + (end - 90)]);
    expect(applyOps(slow.doc, slow.inverse).doc).toEqual(unkeyed());
    const fast = ramped(row(), "speed_up");
    const fastEnd = fast.clip.start + fast.clip.duration;
    expect(fastEnd).toBeLessThan(90);
    expect(others(fast.doc)).toEqual([fastEnd, 200 - (90 - fastEnd)]);
    expect(applyOps(fast.doc, fast.inverse).doc).toEqual(unkeyed());
  });
  it("leaves everything else about the clip as it was: its ways in and out, its sound, its looks, its other keyframes", () => {
    const extra = { fadeIn: 5, fadeOut: 6, transitionIn: { kind: "fade", frames: 4 }, transitionOut: { kind: "fade", frames: 4 }, volume: 0.5, adjust: { grain: 0.2 }, frameBlend: true, keyframes: { opacity: [{ at: 0, value: 0 }, { at: 60, value: 1 }] } };
    const { clip } = ramped(row(extra), "hero");
    expect(clip).toMatchObject({ fadeIn: 5, fadeOut: 6, transitionIn: { kind: "fade", frames: 4 }, transitionOut: { kind: "fade", frames: 4 }, volume: 0.5, adjust: { grain: 0.2 }, frameBlend: true });
    expect(clip.keyframes!.opacity).toEqual([{ at: 0, value: 0 }, { at: 60, value: 1 }]);
  });
  it("takes the place of a ramp the clip already had, over the same footage", () => {
    const first = ramped(row(), "slow_down");
    const second = ramped(first.doc, "speed_up");
    expect(sourceRange(second.clip)).toEqual({ from: 30, to: 120 });
    expect(speedKeysOf(second.clip).map((k) => k.value)).toEqual([1, 3]);
    expect(second.clip.duration).toBeLessThan(90);
    expect(clipOf(second.doc, "c2").start).toBe(second.clip.duration);
  });
  it("ramps an audio clip the same way, on its own track", () => {
    const d = row();
    d.tracks[3].clips = [video("m1", 0, 90, { type: "audio", in: 30 }), video("m2", 90, 30, { type: "audio" })];
    const made = rampOps(d, "m1", "slow_down");
    const after = applyOps(d, prepareOps(made.ok ? made.ops : [])).doc;
    expect(after.tracks[3].clips[0]).toMatchObject({ id: "m1", type: "audio", duration: 135, keyframes: { speed: [{ at: 0, value: 1, ease: "ease_in_out" }, { at: 135, value: 0.33 }] } });
    expect(after.tracks[3].clips[1]).toMatchObject({ id: "m2", start: 135 });
    expect(after.tracks[0]).toEqual(d.tracks[0]); // the video track is not touched
  });
  it("refuses a clip too short, backward, held, locked or not a clip that plays", () => {
    const short = row();
    clipOf(short).duration = 12;
    expect(ramped(short, "slow_down").clip.keyframes!.speed).toHaveLength(2);
    const tiny = row();
    clipOf(tiny).duration = 5;
    expect(rampOps(tiny, "c1", "slow_down")).toEqual({ ok: false, why: "too-short" });
    expect(rampOps(tiny, "c1", "bullet")).toEqual({ ok: false, why: "too-short" });
    expect(rampOps(row({ speed: -1 }), "c1", "slow_down")).toEqual({ ok: false, why: "not-a-clip" });
    expect(rampOps(row({ speed: 0 }), "c1", "slow_down")).toEqual({ ok: false, why: "not-a-clip" });
    expect(rampOps(row(), "x1", "slow_down")).toEqual({ ok: false, why: "not-a-clip" });
    expect(rampOps(row(), "gone", "slow_down")).toEqual({ ok: false, why: "not-a-clip" });
    const locked = row();
    locked.tracks[0].locked = true;
    expect(rampOps(locked, "c1", "slow_down")).toEqual({ ok: false, why: "not-a-clip" });
  });
});

describe("taking a ramp off", () => {
  it("gives the clip its one speed back and the length its footage lasts at it, and moves what follows back", () => {
    for (const extra of [{}, { speed: 2, in: 0, duration: 60 }, { speed: 0.5, duration: 80 }]) {
      for (const ramp of RAMPS) {
        const before = row(extra);
        const { doc, clip: keyed } = ramped(before, ramp.id);
        const plain = removeRampOps(doc, "c1");
        expect(plain.ok).toBe(true);
        const after = applyOps(doc, prepareOps(plain.ok ? plain.ops : []));
        const now = clipOf(after.doc);
        expect(now.keyframes).toEqual({ speed: [] });
        expect(now).toMatchObject({ start: 0, in: clipOf(before).in, speed: clipOf(before).speed });
        // The same footage the ramp played, which is the clip's own less at most what its last frame could not hold.
        expect(sourceRange(now).to, `${ramp.id} ${JSON.stringify(extra)}`).toBeLessThanOrEqual(sourceRange(keyed).to);
        expect(sourceRange(now).to).toBeGreaterThan(sourceRange(keyed).to - now.speed - 1);
        expect(Math.abs(now.duration - clipOf(before).duration)).toBeLessThanOrEqual(Math.ceil(speedKeysOf(keyed).at(-1)!.value / now.speed) + 1);
        const moved = now.duration - clipOf(before).duration;
        expect(["c2", "c3"].map((id) => clipOf(after.doc, id).start)).toEqual(["c2", "c3"].map((id) => clipOf(before, id).start + moved));
        expect(applyOps(after.doc, after.inverse).doc).toEqual(doc);
      }
    }
    // A ramp that ends slow loses nothing: off again, the clip is exactly as long as it was.
    const round = ramped(row(), "slow_down").doc;
    const off = removeRampOps(round, "c1");
    expect(applyOps(round, prepareOps(off.ok ? off.ops : [])).doc).toEqual(unkeyed());
  });
  it("is nothing for a clip with no ramp, or on a locked track, and says which", () => {
    expect(removeRampOps(row(), "c1")).toEqual({ ok: false, why: "not-ramped" });
    expect(removeRampOps(row(), "gone")).toEqual({ ok: false, why: "not-ramped" });
    const locked = ramped(row(), "hero").doc;
    locked.tracks[0].locked = true;
    expect(removeRampOps(locked, "c1")).toEqual({ ok: false, why: "locked" });
  });
});

describe("a ramp's keyframes changed by hand", () => {
  const UP: Keyframe[] = [{ at: 0, value: 1 }, { at: 60, value: 3 }];
  const clip = (extra: Record<string, unknown> = {}) => video("c1", 0, 60, { keyframes: { speed: UP }, ...extra }) as MediaClip;
  const faster: OpInput[] = [{ op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [{ at: 0, value: 1 }, { at: 60, value: 5 }] } } }];
  it("keep the clip's length while the faster curve still fits its file", () => {
    expect(fitSpeedOps(clip(), faster, 180)).toEqual(faster); // 180 frames of footage: exactly the file
    expect(fitSpeedOps(clip(), faster, undefined)).toEqual(faster);
    const other: OpInput[] = [{ op: "update_clip", clipId: "c1", patch: { volume: 0.5 } }];
    expect(fitSpeedOps(clip(), other, 10)).toEqual(other);
  });
  it("cut the clip back to end where its file does when the curve would play past it", () => {
    const fitted = fitSpeedOps(clip(), faster, 150);
    expect(fitted).toHaveLength(2);
    expect(fitted[0]).toMatchObject({ op: "trim_clip", clipId: "c1", edge: "end" });
    const d = sampleDoc();
    d.tracks[0].clips = [clip()];
    const after = clipOf(applyOps(d, prepareOps(fitted)).doc);
    expect(fitsMedia(after, 150)).toBe(true);
    expect(fitsMedia({ ...after, duration: after.duration + 1 }, 150)).toBe(false);
    expect(after.duration).toBeLessThan(60);
  });
  it("cover the clip's own speed too, when its last keyframe goes", () => {
    const last: OpInput[] = [{ op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [] }, speed: 3 } }];
    expect(fitSpeedOps(clip(), last, 180)).toEqual(last);
    expect(fitSpeedOps(clip(), last, 150)[0]).toMatchObject({ op: "trim_clip", to: 50 });
    expect(fitSpeedOps(clip({ in: 149 }), last, 150)).toEqual([]); // not one frame would fit
  });
  it("set the speed under the playhead with a keyframe there, two places and inside what a speed may be", () => {
    expect(speedKeyOps(clip(), 30, 0.5, 600)).toEqual([{ op: "update_clip", clipId: "c1", patch: { keyframes: { speed: [{ at: 0, value: 1 }, { at: 30, value: 0.5 }, { at: 60, value: 3 }] } } }]);
    expect(speedKeyOps(clip(), 60, 0.123, 600)![0]).toMatchObject({ patch: { keyframes: { speed: [{ at: 0, value: 1 }, { at: 60, value: 0.12 }] } } });
    expect(speedKeyOps(clip(), 0, 99, 2000)![0]).toMatchObject({ patch: { keyframes: { speed: [{ at: 0, value: 16 }, { at: 60, value: 3 }] } } });
    expect(speedKeyOps(clip(), 0, 1, 600)).toEqual([]);
    expect(speedKeyOps(clip(), 0, Number.NaN, 600)).toBeNull();
    expect(speedKeyOps(video("c1", 0, 60) as MediaClip, 0, 2, 600)).toBeNull();
  });
});

describe("from the editor", () => {
  it("ramps the one selected clip in one change, and takes the ramp off in one", () => {
    const store = makeStore({ doc: row() });
    store.getState().select(["c1"]);
    rampSelection(store, "bullet");
    const { doc, selection, queue } = store.getState();
    expect(selection.clipIds).toEqual(["c1"]);
    expect(queue.at(-1)).toMatchObject({ label: "speed ramp" });
    expect(doc.tracks[0].clips).toHaveLength(3);
    expect(clipOf(doc).keyframes!.speed).toHaveLength(6);
    removeRamp(store, "c1");
    expect(clipOf(store.getState().doc)).toMatchObject({ duration: 90, in: 30, speed: 1, keyframes: { speed: [] } });
    expect(clipOf(store.getState().doc, "c2").start).toBe(90);
    expect(store.getState().queue.at(-1)).toMatchObject({ label: "speed ramp" });
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
    store.getState().undo();
    expect(store.getState().doc).toEqual(unkeyed());
  });
  it("says why when it cannot", () => {
    const store = makeStore({ doc: row() });
    const notices = noticesOf(store);
    rampSelection(store, "bullet");
    store.getState().select(["c1", "c2"]);
    rampSelection(store, "bullet");
    store.getState().select(["x1"]);
    rampSelection(store, "bullet");
    expect(notices).toEqual(["Select one video clip to ramp its speed.", "Select one video clip to ramp its speed.", "A speed ramp needs a video clip that plays forward, on an unlocked track."]);
    // Remove ramp on a locked track changes nothing and says so, as Apply ramp does.
    const locked = ramped(row(), "hero").doc;
    locked.tracks[0].locked = true;
    const held = makeStore({ doc: locked });
    const heldNotices = noticesOf(held);
    removeRamp(held, "c1");
    expect(held.getState().doc).toEqual(locked);
    expect(heldNotices).toEqual(["That clip is on a locked track. Unlock the track to remove its ramp."]);
    const viewer = makeStore({ doc: row(), canEdit: false });
    viewer.getState().select(["c1"]);
    rampSelection(viewer, "bullet");
    removeRamp(viewer, "c1");
    expect(viewer.getState().doc).toEqual(row());
  });
});
