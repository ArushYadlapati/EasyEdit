import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_LIMITS, measureMedia, type MeasureDeps } from "@/components/media-analysis/measure-media";
import { musicFacts } from "@/lib/analysis/music";
import { LastingTrouble } from "@/lib/analysis/runner";
import { soundProfile } from "@/lib/analysis/sound";
import type { AssetView } from "@/lib/media/types";

const FPS = 10;

const asset = (over: Partial<AssetView>): AssetView => ({
  id: "a1",
  kind: "video",
  name: "clip",
  fileName: "clip.mp4",
  sizeBytes: 1000,
  status: "ready",
  removed: false,
  durationMs: 6000,
  width: 1920,
  height: 1080,
  fps: 30,
  hasAudio: true,
  originalFileId: "orig",
  previewStatus: "none",
  previewFileId: null,
  posterFileId: null,
  event: null,
  uploadedBy: "u1",
  uploadedByName: "Ada",
  createdAt: "2026-11-29T10:00:00.000Z",
  ...over,
});

// A file of two shots (3 s red, then 3 s blue) whose sound is a tone; frames come at FPS a second.
function deps(over: Partial<MeasureDeps> = {}): MeasureDeps & { listened: number } {
  const blob = new Blob(["file"]);
  const flat = (rgb: [number, number, number]) => {
    const px = new Uint8ClampedArray(8 * 8 * 4);
    for (let i = 0; i < px.length; i += 4) px.set([...rgb, 255], i);
    return px;
  };
  const tone = Float32Array.from({ length: 8000 * 6 }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 300 * i) / 8000));
  const out = {
    listened: 0,
    files: { get: vi.fn(async () => ({ ok: true as const, blob })), put: async () => {} },
    scanFrames: vi.fn(async (_b: Blob, from: number, to: number, _side: number, each: (s: number, rgba: Uint8ClampedArray, w: number, h: number) => boolean | void) => {
      for (let i = 0; i < 6 * FPS; i++) {
        const t = i / FPS;
        if (t < from || t >= to) continue;
        each(t, flat(t < 3 ? [220, 20, 20] : [20, 20, 220]), 8, 8);
      }
      return true;
    }),
    decodeVideoFrame: vi.fn(async () => ({ image: {} as CanvasImageSource, width: 240, height: 135 })),
    decodeSound: vi.fn(async () => ({ ok: true as const, sound: { sides: [tone], sampleRate: 8000 } })),
    transcribe: vi.fn(async () => []),
    fetchSavedTranscript: vi.fn(async () => null),
    saveTranscript: vi.fn(async () => true),
    makeCanvas: () => ({
      getContext: () => ({
        fillStyle: "",
        font: "",
        textBaseline: "top" as CanvasTextBaseline,
        fillRect() {},
        drawImage() {},
        fillText() {},
        measureText: () => ({ width: 30 }),
        beginPath() {},
        fill() {},
      }),
      toBlob: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])], { type: "image/jpeg" }),
    }),
    now: () => new Date("2026-11-29T12:00:00.000Z"),
    listen: async (sides: readonly Float32Array[], rate: number) => {
      out.listened++;
      return { ok: true as const, sound: soundProfile(sides, rate), music: musicFacts(sides, rate) };
    },
    ...over,
  };
  return out;
}

const signal = () => new AbortController().signal;

describe("measuring one file", () => {
  it("measures a video's shots, sheet and sound, without hearing its words", async () => {
    const d = deps();
    const { analysis, sheet } = await measureMedia(asset({}), d, signal());
    expect(analysis.kind).toBe("video");
    expect(analysis.picture?.cuts).toEqual([3]);
    expect(analysis.picture?.shots.count).toBe(2);
    expect(analysis.picture?.sheet?.times.length).toBeGreaterThan(0);
    expect(sheet).not.toBeNull();
    expect(analysis.sound?.loudnessDb).toBeLessThan(0);
    expect(analysis.music).toBeNull(); // a steady tone has no beat
    expect(d.transcribe).not.toHaveBeenCalled();
    expect(d.listened).toBe(1);
  });

  it("measures a song's sound and has no picture", async () => {
    const d = deps();
    const { analysis, sheet } = await measureMedia(asset({ kind: "audio", width: null, height: null }), d, signal());
    expect(analysis).toMatchObject({ kind: "audio", picture: null, seconds: 6 });
    expect(analysis.sound).not.toBeNull();
    expect(sheet).toBeNull();
    expect(d.scanFrames).not.toHaveBeenCalled();
  });

  it("doesn't listen to a video with no sound", async () => {
    const d = deps();
    const { analysis } = await measureMedia(asset({ hasAudio: false }), d, signal());
    expect(analysis.sound).toBeNull();
    expect(d.decodeSound).not.toHaveBeenCalled();
  });

  it("gives lasting trouble for a video too long, an unreadable song or no picture", async () => {
    await expect(measureMedia(asset({ durationMs: (BACKGROUND_LIMITS.videoSeconds + 1) * 1000 }), deps(), signal())).rejects.toBeInstanceOf(LastingTrouble);
    const unreadable = deps({ decodeSound: vi.fn(async () => ({ ok: false as const, why: "unreadable" as const })) });
    await expect(measureMedia(asset({ kind: "audio" }), unreadable, signal())).rejects.toBeInstanceOf(LastingTrouble);
    const blind = deps({ scanFrames: vi.fn(async () => false) });
    await expect(measureMedia(asset({}), blind, signal())).rejects.toBeInstanceOf(LastingTrouble);
  });

  it("saves nothing for trouble that may pass: a file that couldn't be read, or a decoder that threw", async () => {
    const offline = deps({ files: { get: vi.fn(async () => ({ ok: false as const, problem: "offline" as const })), put: async () => {} } });
    const err = await measureMedia(asset({ kind: "audio" }), offline, signal()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(LastingTrouble);
    const threw = deps({ decodeSound: vi.fn(async () => Promise.reject(new Error("out of memory"))) });
    const err2 = await measureMedia(asset({}), threw, signal()).catch((e: unknown) => e);
    expect(err2).not.toBeInstanceOf(LastingTrouble);
  });

  it("says a too-long song is too long", async () => {
    const err = await measureMedia(asset({ kind: "audio", durationMs: (BACKGROUND_LIMITS.soundSeconds + 1) * 1000 }), deps(), signal()).catch((e: unknown) => e);
    expect(err).toMatchObject({ reason: "The audio is too long to listen to in the background." });
  });

  it("stops when told to", async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(measureMedia(asset({}), deps(), stop.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
