import { describe, expect, it } from "vitest";
import { exportPlaceholderLabel, mediaSchedule } from "@/lib/export/media-schedule";
import { DEFAULT_TRANSFORM, createEmptyDoc, type MediaClip } from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";

const SAMPLE = { c1: { fileId: "prev-a" }, c2: { fileId: "prev-a" } };

describe("the media schedule", () => {
  it("gives each drawn clip its frames and the moment of its file for each", () => {
    const { clips, lastUse } = mediaSchedule(sampleDoc(), SAMPLE);
    expect(clips.map((c) => ({ clipId: c.clipId, kind: c.kind, fileId: c.fileId, start: c.start, end: c.end }))).toEqual([
      { clipId: "c1", kind: "video", fileId: "prev-a", start: 0, end: 30 },
      { clipId: "c2", kind: "video", fileId: "prev-a", start: 30, end: 60 },
    ]);
    expect(clips[0].seconds).toHaveLength(30);
    expect([clips[0].seconds[0], clips[0].seconds[29]]).toEqual([0, 29 / 30]);
    expect(clips[1].seconds[0]).toBe(0); // the fixture's c2 starts at in 0 too
    expect(lastUse).toEqual({ "prev-a": 59 });
  });

  it("follows speed and in point, and two halves of a split clip continue one another", () => {
    const d = createEmptyDoc("short_9x16");
    // a clip at in 60, speed 2, split at frame 30: the second half starts at in 60 + 30 × 2 = 120
    d.tracks[0].clips = [video("s1", 0, 30, { in: 60, speed: 2 }), video("s2", 30, 15, { in: 120, speed: 2 })];
    const { clips } = mediaSchedule(d, { s1: { fileId: "f" }, s2: { fileId: "f" } });
    expect([clips[0].seconds[0], clips[0].seconds[15], clips[0].seconds[29]]).toEqual([2, 3, 118 / 30]);
    expect(clips[1].seconds[0]).toBe(4); // one step after s1's last moment, (60 + 30 × 2) / 30
  });

  it("schedules overlapping layers in drawing order, and an image without times", () => {
    const d = createEmptyDoc("short_9x16");
    d.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [] });
    d.tracks[0].clips = [video("v", 0, 60)];
    d.tracks[1].clips = [video("i", 10, 20, { type: "image", assetId: "b" })];
    const { clips, lastUse } = mediaSchedule(d, { v: { fileId: "f" }, i: { fileId: "logo" } });
    expect(clips.map((c) => [c.clipId, c.kind, c.start, c.end, c.seconds.length])).toEqual([["v", "video", 0, 60, 60], ["i", "image", 10, 30, 0]]);
    expect(lastUse).toEqual({ f: 59, logo: 29 });
  });

  it("keeps a file's latest frame as its last use, whichever of its clips is scheduled last", () => {
    const d = createEmptyDoc("short_9x16");
    d.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [] });
    d.tracks[0].clips = [video("long", 0, 90)];
    d.tracks[1].clips = [video("short", 10, 20)]; // drawn after "long", ends before it
    expect(mediaSchedule(d, { long: { fileId: "f" }, short: { fileId: "f" } }).lastUse).toEqual({ f: 89 });
  });

  it("leaves out what draws no picture from a file: placeholders, audio, hidden tracks, invisible clips", () => {
    const d = sampleDoc();
    d.tracks[3].clips = [video("m", 0, 30, { type: "audio" })];
    const placeholders = mediaSchedule(d, { c1: { label: "Media removed" }, c2: { fileId: "prev-a" }, m: { fileId: "song" } });
    expect(placeholders.clips.map((c) => c.clipId)).toEqual(["c2"]);
    expect(placeholders.lastUse).toEqual({ "prev-a": 59 });
    expect(mediaSchedule(sampleDoc(), { c2: { fileId: "prev-a" } }).clips.map((c) => c.clipId)).toEqual(["c2"]); // c1 has no entry
    const hidden = sampleDoc();
    hidden.tracks[0].hidden = true;
    expect(mediaSchedule(hidden, SAMPLE)).toEqual({ clips: [], lastUse: {} });
    const faded = sampleDoc();
    (faded.tracks[0].clips[0] as MediaClip).transform.opacity = 0;
    expect(mediaSchedule(faded, SAMPLE).clips.map((c) => c.clipId)).toEqual(["c2"]);
  });

  it("keeps a crossfade's outgoing clip drawing past its out point for the crossfade's length", () => {
    const crossfade = { transitionIn: { kind: "crossfade", frames: 10 } };
    const d = createEmptyDoc("short_9x16");
    d.tracks[0].clips = [video("A", 0, 30, { in: 15 }), video("B", 30, 30, { assetId: "b", ...crossfade })];
    const { clips, lastUse } = mediaSchedule(d, { A: { fileId: "f" }, B: { fileId: "g" } });
    expect(clips.map((c) => [c.clipId, c.start, c.end, c.seconds.length])).toEqual([["A", 0, 40, 40], ["B", 30, 60, 30]]);
    expect(clips[0].seconds[39]).toBe((15 + 39) / 30); // the moments run on past the out point
    expect(lastUse).toEqual({ f: 39, g: 59 });

    const plain = createEmptyDoc("short_9x16");
    plain.tracks[0].clips = [video("A", 0, 30, { in: 15 }), video("B", 30, 30, { assetId: "b" })];
    expect(mediaSchedule(plain, { A: { fileId: "f" }, B: { fileId: "g" } }).clips.map((c) => [c.clipId, c.end, c.seconds.length])).toEqual([["A", 30, 30], ["B", 60, 30]]);

    // A crossfade longer than half a clip that also fades out is cut to half of it, and the outgoing clip with it.
    const cut = createEmptyDoc("short_9x16");
    cut.tracks[0].clips = [video("A", 0, 30), video("B", 30, 12, { transitionIn: { kind: "crossfade", frames: 10 }, transitionOut: { kind: "fade", frames: 10 } })];
    expect(mediaSchedule(cut, { A: { fileId: "f" } }).clips[0].end).toBe(36);
  });

  it("times the tail by the incoming clip's crossfade as it draws, whole when that clip is itself crossfaded out of", () => {
    const crossfade = { transitionIn: { kind: "crossfade", frames: 10 } };
    const d = createEmptyDoc("short_9x16");
    d.tracks[0].clips = [
      video("A", 0, 30),
      video("B", 30, 12, { ...crossfade, transitionOut: { kind: "fade", frames: 10 } }),
      video("C", 42, 30, crossfade),
    ];
    const { clips } = mediaSchedule(d, { A: { fileId: "f" }, B: { fileId: "f" }, C: { fileId: "f" } });
    expect(clips.map((c) => [c.clipId, c.end, c.seconds.length])).toEqual([["A", 40, 40], ["B", 52, 22], ["C", 72, 30]]);
    const short = createEmptyDoc("short_9x16");
    // A one-frame clip with an effect at each end has room for neither: the crossfade is cut to 0 frames, so no tail.
    short.tracks[0].clips = [video("A", 0, 30), video("B", 30, 1, { ...crossfade, transitionOut: { kind: "fade", frames: 10 } })];
    expect(mediaSchedule(short, { A: { fileId: "f" } }).clips[0].end).toBe(30);
  });

  it("keeps the outgoing clip drawing under every kind that blends from it, and under no other", () => {
    const ends = (transitionIn: Record<string, unknown>) => {
      const d = createEmptyDoc("short_9x16");
      d.tracks[0].clips = [video("A", 0, 30, { in: 15 }), video("B", 30, 30, { assetId: "b", transitionIn: { frames: 10, ...transitionIn } })];
      const { clips, lastUse } = mediaSchedule(d, { A: { fileId: "f" }, B: { fileId: "g" } });
      return [clips[0].end, clips[0].seconds.length, lastUse.f];
    };
    for (const kind of ["crossfade", "wipe", "iris", "blur", "push"]) expect(ends({ kind }), kind).toEqual([40, 40, 39]);
    for (const kind of ["fade", "slide", "zoom", "whip", "dip", "spin", "flash"]) expect(ends({ kind }), kind).toEqual([30, 30, 29]);
    expect(ends({ kind: "custom", from: { opacity: 0 } })).toEqual([30, 30, 29]);
  });

  it("schedules a clip that fades in from opacity 0 with its opacity keyframes", () => {
    const d = sampleDoc();
    const c1 = d.tracks[0].clips[0] as MediaClip;
    c1.transform.opacity = 0;
    c1.keyframes = { opacity: [{ at: 0, value: 0 }, { at: 10, value: 1 }] };
    expect(mediaSchedule(d, SAMPLE).clips.map((c) => c.clipId)).toEqual(["c1", "c2"]);
  });

  it("marks a clip whose slow motion is smoothed, so its reader hands over two frames, and no other clip", () => {
    const d = createEmptyDoc("short_9x16");
    d.tracks[0].clips = [
      video("slow", 0, 4, { speed: 0.5, frameBlend: true }),
      video("plain", 4, 4, { speed: 0.5 }), // slowed, the switch off
      video("fast", 8, 4, { speed: 2, frameBlend: true }), // the switch on, not slowed
      video("back", 12, 4, { in: 30, speed: -0.5, frameBlend: true }),
    ];
    const files = { slow: { fileId: "f" }, plain: { fileId: "f" }, fast: { fileId: "f" }, back: { fileId: "f" } };
    const { clips } = mediaSchedule(d, files);
    expect(clips.map((c) => [c.clipId, c.blend])).toEqual([["slow", true], ["plain", undefined], ["fast", undefined], ["back", undefined]]);
    // The moments are the same either way, and a clip that is not smoothed has no such key at all.
    expect(clips[0].seconds).toEqual([0, 0.5 / 30, 1 / 30, 1.5 / 30]);
    expect(clips[1]).toEqual({ clipId: "plain", kind: "video", fileId: "f", start: 4, end: 8, seconds: [0, 0.5 / 30, 1 / 30, 1.5 / 30] });
  });

  it("smooths a slowed clip's tail under a crossfade, and a slowed clip inside a nest", () => {
    const d = createEmptyDoc("short_9x16");
    d.tracks[0].clips = [video("A", 0, 30, { speed: 0.5, frameBlend: true }), video("B", 30, 30, { assetId: "b", transitionIn: { kind: "crossfade", frames: 10 } })];
    const tail = mediaSchedule(d, { A: { fileId: "f" }, B: { fileId: "g" } }).clips[0];
    expect([tail.end, tail.blend, tail.seconds[39]]).toEqual([40, true, 39 / 60]);

    const nested = createEmptyDoc("short_9x16");
    const inner = { id: "nv", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("in", 0, 20, { speed: 0.25, frameBlend: true })] };
    nested.tracks[0].clips = [{ id: "n", type: "nest", start: 10, duration: 20, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM }, tracks: [inner] } as never];
    const placed = mediaSchedule(nested, { "n/in": { fileId: "f" } }).clips;
    expect(placed.map((c) => [c.clipId, c.start, c.blend])).toEqual([["n/in", 10, true]]);
  });

  it("names a clip's placeholder by its label, or by its kind", () => {
    const label = exportPlaceholderLabel({ c1: { label: "Media removed" }, c2: { fileId: "prev-a" } });
    expect(label(video("c1", 0, 30) as MediaClip)).toBe("Media removed");
    expect(label(video("c2", 0, 30) as MediaClip)).toBe("Video");
    expect(label(video("i", 0, 30, { type: "image" }) as MediaClip)).toBe("Image");
  });
});
