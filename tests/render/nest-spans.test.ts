import { describe, expect, it } from "vitest";
import { saveFrameRequest } from "@/lib/editor/frame-render";
import { mediaWants, upcomingAssetIds } from "@/lib/editor/media-plan";
import { mediaSchedule } from "@/lib/export/media-schedule";
import { jobClips, planExportMedia } from "@/lib/export/media-sources";
import { drawFrame, type ResolvedSource } from "@/lib/render/compositor";
import { FROM_BEFORE } from "@/lib/render/effects";
import { nestSpans } from "@/lib/render/nest-spans";
import { DEFAULT_TRANSFORM, createEmptyDoc, type Clip, type NestClip, type TimelineDoc } from "@/lib/timeline";
import { video } from "../editor/fixtures";
import { assetView } from "../helpers/media-services";
import { placedFrame } from "./placed-ctx";

const PICTURE: ResolvedSource = { image: { tag: "frame" } as unknown as CanvasImageSource, width: 1080, height: 1920 };
const library = { assets: { a: assetView(), b: assetView({ id: "b", previewFileId: "prev-b" }) }, loaded: true };

const nest = (start: number, duration: number, at: number, clips: Clip[], extra: Record<string, unknown> = {}): NestClip =>
  ({
    id: "n", type: "nest", start, duration, in: at, volume: 1, transform: { ...DEFAULT_TRANSFORM },
    tracks: [{ id: "nv", kind: "video", name: "nv", muted: false, hidden: false, locked: false, clips }],
    ...extra,
  }) as NestClip;

function project(clips: Clip[]): TimelineDoc {
  const d = createEmptyDoc("short_9x16");
  d.tracks[0].clips = clips;
  return d;
}

// The ids of the pictures the compositor asks for at a frame, as the export's drawing asks the decoded ones for them.
function asked(d: TimelineDoc, frame: number): string[] {
  const ids = new Set<string>();
  const { frame: ctx, makeLayer } = placedFrame(1080, 1920);
  drawFrame(ctx.ctx, d, frame, { resolveSource: (clip) => (ids.add(clip.id), PICTURE), finish: null, makeLayer });
  return [...ids].sort();
}

// What the export decodes, the preview plays and Save frame reads at a frame: each must have every picture drawn.
function readers(d: TimelineDoc) {
  const plan = planExportMedia(d, library);
  const { clips } = mediaSchedule(d, jobClips(plan));
  return (frame: number) => ({
    schedule: clips.filter((c) => c.start <= frame && frame < c.end).map((c) => c.clipId).sort(),
    preview: mediaWants(d, frame, { playing: false, rate: 1 }).filter((w) => w.type !== "audio").map((w) => w.clipId).sort(),
    saved: saveFrameRequest(d, frame, { width: 1080, height: 1920 }, plan).sources.map((s) => s.clipId).sort(),
  });
}

function everyFrameMatches(d: TimelineDoc, last: number, label: string): void {
  const read = readers(d);
  for (let frame = 0; frame <= last; frame++) {
    const drawn = asked(d, frame);
    expect(read(frame), `${label} at ${frame}`).toEqual({ schedule: drawn, preview: drawn, saved: drawn });
  }
}

describe("a nest's pictures where its cut and a blend meet", () => {
  it("a nest trimmed at its end that the next clip blends from has its clip decoded and played on under the blend", () => {
    for (const kind of FROM_BEFORE) {
      // The nest plays 30 frames of a clip 60 long; b comes in over it for 10.
      const d = project([nest(0, 30, 0, [video("a", 0, 60)]), video("b", 30, 30, { assetId: "b", transitionIn: { kind, frames: 10 } })]);
      expect(asked(d, 35), kind).toEqual(["b", "n/a"]);
      everyFrameMatches(d, 60, kind);
      // At its moment of the nest's own timeline, which runs on past the cut.
      const scheduled = mediaSchedule(d, jobClips(planExportMedia(d, library))).clips.find((c) => c.clipId === "n/a")!;
      expect([scheduled.start, scheduled.end, scheduled.seconds[35]]).toEqual([0, 40, 35 / 30]);
      expect(mediaWants(d, 35, { playing: true, rate: 1 }).find((w) => w.clipId === "n/a")).toMatchObject({ seconds: 35 / 30, volume: 0, rate: 1 });
    }
  });

  it("a nest cut at, or just past, a blend inside it has the outgoing clip it draws under the blend decoded too, though its cut leaves that clip out", () => {
    for (const kind of FROM_BEFORE) {
      for (const at of [100, 105]) {
        // Inside, B comes in over A for 20 frames from 100; the nest plays from `at`.
        const inner = [video("A", 0, 100), video("B", 100, 100, { assetId: "b", transitionIn: { kind, frames: 20 } })];
        const d = project([nest(0, 60, at, inner)]);
        expect(asked(d, 2), `${kind} ${at}`).toEqual(["n/A", "n/B"]);
        everyFrameMatches(d, 60, `${kind} ${at}`);
        expect(jobClips(planExportMedia(d, library))["n/A"], `${kind} ${at}`).toEqual({ fileId: "prev-a" });
        // Project frame 2 is the nest's own frame at + 2, and A plays on there from its in point 0.
        const scheduled = mediaSchedule(d, jobClips(planExportMedia(d, library))).clips.find((c) => c.clipId === "n/A")!;
        expect([scheduled.start, scheduled.end, scheduled.seconds[2]], `${kind} ${at}`).toEqual([0, 120 - at, (at + 2) / 30]);
      }
    }
  });

  it("a nest's spans are where it draws each picture, and a project with no nest has none", () => {
    const d = project([nest(10, 30, 5, [video("a", 0, 60)])]);
    expect([...nestSpans(d).values()].map(({ clip, from, to }) => [clip.id, from, to])).toEqual([["n/a", 10, 40]]);
    expect(nestSpans(project([video("a", 0, 60)])).size).toBe(0);
    const hidden = project([nest(0, 30, 0, [video("a", 0, 60)])]);
    hidden.tracks[0].hidden = true;
    expect(nestSpans(hidden).size).toBe(0);
    // The preview reads ahead for a picture a nest is about to draw.
    const cut = project([nest(40, 60, 100, [video("A", 0, 100), video("B", 100, 100, { assetId: "b", transitionIn: { kind: "wipe", frames: 20 } })])]);
    expect(upcomingAssetIds(cut, 0)).toEqual(expect.arrayContaining(["a", "b"]));
  });

  it("everything else is read as before: a nest that plays to the end of its timeline, and one with no blend at its edges", () => {
    const ended = project([nest(0, 30, 0, [video("a", 0, 30)]), video("b", 30, 30, { assetId: "b", transitionIn: { kind: "wipe", frames: 10 } })]);
    everyFrameMatches(ended, 60, "ended");
    const plain = project([nest(0, 30, 15, [video("a", 0, 60)]), video("b", 30, 30, { assetId: "b" })]);
    everyFrameMatches(plain, 60, "plain");
  });
});
