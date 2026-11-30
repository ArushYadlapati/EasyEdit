import { describe, expect, it } from "vitest";
import { followPlan } from "@/lib/editor/follow";
import { MESSAGES } from "@/lib/editor/messages";
import { DEFAULT_TRANSFORM, movedAlike, type CameraClip, type Clip, type TimelineDoc, type Track } from "@/lib/timeline";
import { text, video } from "./fixtures";
import { docWithCaptions } from "../helpers/docs";

// Follow reads the video's picture through the video's own place and the follower's through its own. A camera moves
// both: where it moves them alike, what was found still lands on the thing, and where it does not, Follow says so.

const HD = { width: 1920, height: 1080 };
const sizeOf = () => HD;
const camera = (id: string, start: number, duration: number, extra: Partial<CameraClip> = {}): CameraClip => ({ id, type: "camera", start, duration, transform: { ...DEFAULT_TRANSFORM, x: 0.6, scale: 1.4 }, ...extra });
const overlay = (id: string, clips: Clip[], extra: Partial<Track> = {}): Track => ({ id, kind: "overlay", name: id, muted: false, hidden: false, locked: false, clips, ...extra });
// A 16:9 project: v1 [c1 0–300], t1 [x1 60–180], cap, a1; with a camera track put in at `at`, if one is given.
function doc(cameraTrack?: { at: number; track: Track }, change: (d: TimelineDoc) => void = () => {}): TimelineDoc {
  const d = docWithCaptions("long_16x9");
  d.tracks[0].clips = [video("c1", 0, 300)];
  d.tracks[1].clips = [text("x1", 60, 120, { transform: { ...DEFAULT_TRANSFORM, x: 0.3, y: 0.4 } })];
  if (cameraTrack) d.tracks.splice(cameraTrack.at, 0, cameraTrack.track);
  change(d);
  return d;
}
const clipOf = (d: TimelineDoc, id: string) => d.tracks.flatMap((t) => t.clips).find((c) => c.id === id)!;

describe("Follow under a camera", () => {
  it("follows where one camera moves the clip and the video alike, as it does with none", () => {
    expect(followPlan(doc({ at: 2, track: overlay("cam", [camera("k1", 0, 300)]) }), "x1", 90, sizeOf)).toMatchObject({ ok: true, from: 60, to: 180 });
    // A camera on for part of the stretch moves both while it is on.
    expect(followPlan(doc({ at: 2, track: overlay("cam", [camera("k1", 100, 40)]) }), "x1", 90, sizeOf)).toMatchObject({ ok: true });
    // One that moves only the video, outside the stretch, changes nothing that is followed.
    expect(followPlan(doc({ at: 1, track: overlay("cam", [camera("k1", 200, 40)]) }), "x1", 90, sizeOf)).toMatchObject({ ok: true });
    // A hidden camera moves nothing.
    expect(followPlan(doc({ at: 1, track: overlay("cam", [camera("k1", 0, 300)], { hidden: true }) }), "x1", 90, sizeOf)).toMatchObject({ ok: true });
  });

  it("is refused, plainly, where a camera moves the clip and the video apart", () => {
    // The camera is between the two: it moves the video and not the text.
    expect(followPlan(doc({ at: 1, track: overlay("cam", [camera("k1", 0, 300)]) }), "x1", 90, sizeOf)).toEqual({ ok: false, why: "camera" });
    // Only for some of the stretch is enough.
    expect(followPlan(doc({ at: 1, track: overlay("cam", [camera("k1", 170, 20)]) }), "x1", 90, sizeOf)).toEqual({ ok: false, why: "camera" });
    // In front of both, but at different depths.
    const pinned = doc({ at: 2, track: overlay("cam", [camera("k1", 0, 300)]) }, (d) => void ((d.tracks[1].clips[0] as { depth?: number }).depth = 0));
    expect(followPlan(pinned, "x1", 90, sizeOf)).toEqual({ ok: false, why: "camera" });
    expect(MESSAGES.followRefused.camera).toBe("A camera moves this clip and the video under it differently, so nothing in it can be followed yet. Put the two under the same camera at the same depth.");
  });
});

describe("whether a camera moves two clips alike", () => {
  it("is so with no camera, under one camera at one depth, and for two clips that no camera moves", () => {
    const d = doc({ at: 2, track: overlay("cam", [camera("k1", 0, 300)]) });
    expect(movedAlike(doc().tracks, clipOf(doc(), "c1"), clipOf(doc(), "x1"), 0, 300)).toBe(true);
    expect(movedAlike(d.tracks, clipOf(d, "c1"), clipOf(d, "x1"), 0, 300)).toBe(true);
    const both = doc({ at: 2, track: overlay("cam", [camera("k1", 0, 300)]) }, (p) => {
      for (const clip of [p.tracks[0].clips[0], p.tracks[1].clips[0]]) (clip as { depth?: number }).depth = 0;
    });
    expect(movedAlike(both.tracks, clipOf(both, "c1"), clipOf(both, "x1"), 0, 300)).toBe(true);
  });

  it("is not so under two cameras, nor where one clip is moved and the other is not", () => {
    const two = doc({ at: 1, track: overlay("near", [camera("k1", 0, 300)]) }, (d) => d.tracks.splice(3, 0, overlay("far", [camera("k2", 0, 300)])));
    expect(movedAlike(two.tracks, clipOf(two, "c1"), clipOf(two, "x1"), 0, 300)).toBe(false);
    // An adjustment layer is never moved; a video under a camera is.
    const layered = doc({ at: 1, track: overlay("cam", [camera("k1", 0, 300)]) }, (d) => d.tracks.splice(3, 0, overlay("j", [{ id: "j1", type: "adjustment", start: 0, duration: 300, transform: { ...DEFAULT_TRANSFORM } }])));
    expect(movedAlike(layered.tracks, clipOf(layered, "c1"), clipOf(layered, "j1"), 0, 300)).toBe(false);
    expect(movedAlike(layered.tracks, clipOf(layered, "c1"), clipOf(layered, "j1"), 0, 0)).toBe(true);
  });
});
