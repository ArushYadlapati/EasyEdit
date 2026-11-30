import { afterEach, describe, expect, it, vi } from "vitest";
import { renderFrame, saveFrameRequest, type FrameCanvas, type FrameDeps } from "@/lib/editor/frame-render";
import { planPreviewSheet } from "@/lib/editor/preview-sheet";
import { planThumbnail } from "@/lib/editor/thumbnail";
import { PROBE_BASE } from "@/lib/export/fonts";
import { planExportMedia } from "@/lib/export/media-sources";
import type { AssetView } from "@/lib/media/types";
import { PLACEHOLDER_FILL, drawFrame, releaseKeptCanvases, type Ctx2D, type ResolvedSource } from "@/lib/render/compositor";
import { thumbnailFrame } from "@/lib/render/thumbnail-frame";
import { DEFAULT_TRANSFORM, type Clip, type MediaClip, type TimelineDoc } from "@/lib/timeline";
import { docWithCaptions } from "../helpers/docs";
import { assetView } from "../helpers/media-services";
import { fakeCtx } from "../render/fake-ctx";
import { sampleDoc, text, video } from "./fixtures";

const lib = (assets: AssetView[] = [assetView()]) => ({ assets: Object.fromEntries(assets.map((a) => [a.id, a])), loaded: true });
const VIDEO_FRAME = { tag: "video frame" } as unknown as CanvasImageSource;
const PNG = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });
const TALL = { width: 720, height: 1280 };

function setup(over: Partial<FrameDeps> = {}) {
  const made = fakeCtx();
  const encoded: [string, number | undefined][] = [];
  const closed: string[] = [];
  const canvas: FrameCanvas = { getContext: () => made.ctx, toBlob: (done, type, quality) => { encoded.push([type, quality]); done(PNG); } };
  const deps = {
    readFile: vi.fn(async (fileId: string) => new Blob([fileId])),
    decodeVideo: vi.fn(async () => ({ image: VIDEO_FRAME, width: 720, height: 1280 })),
    decodeImage: vi.fn(async () => ({ image: { close: () => closed.push("image") } as unknown as ImageBitmap, width: 400, height: 300 })),
    loadFonts: vi.fn(async () => {}),
    resolveFont: (f: string) => `"${f}"`,
    makeCanvas: vi.fn(() => canvas),
    ...over,
  } satisfies FrameDeps;
  return { deps, calls: made.calls, encoded, closed };
}

describe("which pictures a saved frame needs", () => {
  it("each clip under the frame that draws from a file, at its moment", () => {
    expect(saveFrameRequest(sampleDoc(), 45, TALL, planExportMedia(sampleDoc(), lib()))).toMatchObject({
      frame: 45, size: TALL, type: "image/png",
      sources: [{ clipId: "c2", kind: "video", fileId: "prev-a", seconds: 0.5, stillId: null }], // (0 + 15) / 30
    });
  });

  it("a crossfade's outgoing clip past its out point, at the moment it has run on to, and a clip fading in from 0", () => {
    const d = sampleDoc();
    d.tracks[0].clips = [
      video("c1", 0, 30, { in: 15, transform: { ...DEFAULT_TRANSFORM, opacity: 0 }, keyframes: { opacity: [{ at: 0, value: 0 }, { at: 10, value: 1 }] } }),
      video("c2", 30, 30, { transitionIn: { kind: "crossfade", frames: 10 } }),
    ];
    const plan = planExportMedia(d, lib());
    expect(saveFrameRequest(d, 35, TALL, plan).sources).toEqual([
      { clipId: "c1", kind: "video", fileId: "prev-a", seconds: (15 + 35) / 30, stillId: null },
      { clipId: "c2", kind: "video", fileId: "prev-a", seconds: 5 / 30, stillId: null },
    ]);
    expect(saveFrameRequest(d, 5, TALL, plan).sources.map((s) => s.clipId)).toEqual(["c1"]);
    expect(saveFrameRequest(d, 40, TALL, plan).sources.map((s) => s.clipId)).toEqual(["c2"]);
  });

  it("a nest's clips are read where the nest plays them, under the ids the nest draws them by, as the export and the contact sheet read them", () => {
    const d = sampleDoc();
    const inner = video("in1", 0, 90, { in: 30 });
    d.tracks[0].clips = [
      { id: "n1", type: "nest", name: "Nest", start: 0, duration: 60, in: 15, volume: 1, transform: { ...DEFAULT_TRANSFORM }, tracks: [{ id: "nv", kind: "video", name: "nv", muted: false, hidden: false, locked: false, clips: [inner] }] } as unknown as Clip,
    ];
    d.tracks[1].clips = [];
    const library = lib();
    // Project frame 10 is the nest's frame 25, and the clip starts 30 frames into its file.
    expect(saveFrameRequest(d, 10, TALL, planExportMedia(d, library)).sources).toEqual([{ clipId: "n1/in1", kind: "video", fileId: "prev-a", seconds: (30 + 25) / 30, stillId: null }]);
    // At the dashboard picture's frame, Save frame, the dashboard picture and the contact sheet name the same pictures.
    const at = thumbnailFrame(d);
    const thumbnail = planThumbnail(d, library);
    const sheet = planPreviewSheet(d, library);
    if (thumbnail.kind !== "draw" || sheet.kind !== "draw") throw new Error("expected pictures");
    const ids = (sources: { clipId: string }[]) => sources.map((source) => source.clipId);
    expect(ids(saveFrameRequest(d, at, TALL, planExportMedia(d, library)).sources)).toEqual(["n1/in1"]);
    expect(ids(thumbnail.sources)).toEqual(["n1/in1"]);
    expect(ids(sheet.tiles.find((tile) => tile.frame === at)!.sources)).toEqual(["n1/in1"]);
  });

  it("a clip whose media was removed draws the preview's placeholder, with its label", async () => {
    const request = saveFrameRequest(sampleDoc(), 10, TALL, planExportMedia(sampleDoc(), lib([assetView({ removed: true })])));
    expect(request.sources).toEqual([]);
    expect(request.placeholderLabel?.(video("c1", 0, 30) as MediaClip)).toBe("Media removed");
    const { deps, calls } = setup();
    expect(await renderFrame(sampleDoc(), request, deps)).toMatchObject({ kind: "picture" });
    expect(calls.some(([name, value]) => name === "fillText" && value === "Media removed")).toBe(true);
    expect(calls.some(([name, value]) => name === "set fillStyle" && value === PLACEHOLDER_FILL.video)).toBe(true);
  });
});

describe("a saved frame of smooth slow motion", () => {
  // c1 at half speed, smoothed: frame 5 falls halfway between two frames of its file.
  const slowed = (extra: Record<string, unknown> = {}) => {
    const d = sampleDoc();
    d.tracks[0].clips[0] = video("c1", 0, 30, { speed: 0.5, frameBlend: true, ...extra });
    return d;
  };
  const SECOND_FRAME = { tag: "the frame after" } as unknown as CanvasImageSource;
  const pair = async () => ({ image: VIDEO_FRAME, width: 720, height: 1280, next: { image: SECOND_FRAME, mix: 0.5 } });

  it("asks for that clip's picture as two frames, and for no other clip's", () => {
    const d = slowed();
    const plan = planExportMedia(d, lib());
    expect(saveFrameRequest(d, 5, TALL, plan).sources).toEqual([{ clipId: "c1", kind: "video", fileId: "prev-a", seconds: 2.5 / 30, stillId: null, blend: true }]);
    expect(saveFrameRequest(d, 45, TALL, plan).sources).toEqual([{ clipId: "c2", kind: "video", fileId: "prev-a", seconds: 0.5, stillId: null }]);
    const off = slowed({ frameBlend: false });
    expect(saveFrameRequest(off, 5, TALL, planExportMedia(off, lib())).sources[0]).not.toHaveProperty("blend");
  });

  it("decodes the two frames and draws them mixed", async () => {
    const d = slowed();
    const { deps, calls } = setup({ decodeVideo: vi.fn(pair) });
    const mixed = fakeCtx();
    const canvas = { tag: "mixed" };
    Object.assign(mixed.ctx as unknown as Record<string, unknown>, { canvas });
    // The compositor's own canvas for the mix is an OffscreenCanvas, which this test stands in for.
    const original = globalThis.OffscreenCanvas;
    globalThis.OffscreenCanvas = class { getContext() { return mixed.ctx; } } as unknown as typeof OffscreenCanvas;
    try {
      expect(await renderFrame(d, saveFrameRequest(d, 5, TALL, planExportMedia(d, lib())), deps)).toMatchObject({ kind: "picture" });
    } finally {
      globalThis.OffscreenCanvas = original;
    }
    expect(deps.decodeVideo).toHaveBeenCalledWith(expect.any(Blob), 2.5 / 30, "c1", true);
    expect(mixed.calls.filter(([name]) => name === "drawImage").map(([, image]) => image)).toEqual([VIDEO_FRAME, SECOND_FRAME]);
    expect(mixed.calls).toContainEqual(["set globalAlpha", 0.5]);
    expect(calls.filter(([name]) => name === "drawImage").map(([, image]) => image)).toEqual([canvas]);
  });

  it("from footage with more frames than its copy keeps, reads the original, and the copy when the original cannot be read or decoded", async () => {
    const d = slowed();
    const fast = lib([assetView({ fps: 120 })]);
    const request = saveFrameRequest(d, 5, TALL, planExportMedia(d, fast));
    expect(request.sources).toEqual([{ clipId: "c1", kind: "video", fileId: "orig-a", seconds: 2.5 / 30, stillId: null, blend: true, fallbackId: "prev-a" }]);

    const able = setup({ decodeVideo: vi.fn(pair) });
    expect(await renderFrame(d, request, able.deps)).toMatchObject({ kind: "picture" });
    expect(vi.mocked(able.deps.readFile).mock.calls.map(([id]) => id)).toEqual(["orig-a"]);

    const unread = setup({ readFile: vi.fn(async (fileId: string) => (fileId === "orig-a" ? null : new Blob([fileId]))), decodeVideo: vi.fn(pair) });
    expect(await renderFrame(d, request, unread.deps)).toMatchObject({ kind: "picture" });
    expect(vi.mocked(unread.deps.readFile).mock.calls.map(([id]) => id)).toEqual(["orig-a", "prev-a"]);
    expect(unread.deps.decodeVideo).toHaveBeenCalledTimes(1);

    let asked = 0;
    const undecoded = setup({ decodeVideo: vi.fn(async () => ((asked += 1) === 1 ? null : pair())) });
    expect(await renderFrame(d, request, undecoded.deps)).toMatchObject({ kind: "picture" });
    expect(vi.mocked(undecoded.deps.readFile).mock.calls.map(([id]) => id)).toEqual(["orig-a", "prev-a"]);
    expect(undecoded.deps.decodeVideo).toHaveBeenCalledTimes(2);

    // With neither, it fails as any frame does, named by the last step that failed.
    expect(await renderFrame(d, request, setup({ readFile: vi.fn(async () => null) }).deps)).toEqual({ kind: "failed", why: "read" });
    expect(await renderFrame(d, request, setup({ decodeVideo: vi.fn(async () => null) }).deps)).toEqual({ kind: "failed", why: "decode" });
  });
});

describe("drawing one frame", () => {
  it("draws the frame at the asked size and type, with each decoded picture, after its fonts load", async () => {
    const { deps, calls, encoded } = setup();
    const request = saveFrameRequest(sampleDoc(), 45, TALL, planExportMedia(sampleDoc(), lib()));
    expect(await renderFrame(sampleDoc(), request, deps)).toEqual({ kind: "picture", blob: PNG });
    expect(deps.makeCanvas).toHaveBeenCalledWith(720, 1280);
    expect(deps.readFile).toHaveBeenCalledWith("prev-a");
    expect(deps.decodeVideo).toHaveBeenCalledWith(expect.any(Blob), 0.5, "c2"); // the clip, so the caller can size its picture
    expect(deps.loadFonts).toHaveBeenCalledWith([{ font: '700 100px "Geist"', text: `${PROBE_BASE}h` }]);
    expect(calls.filter(([name]) => name === "setTransform")).toEqual([["setTransform", 720 / 1080, 0, 0, 1280 / 1920, 0, 0]]);
    expect(calls.some(([name, first]) => name === "drawImage" && first === VIDEO_FRAME)).toBe(true);
    expect(encoded).toEqual([["image/png", undefined]]);
  });

  it("scales each axis on its own, so a rounded size is filled exactly", async () => {
    const { deps, calls } = setup();
    const page = { ...sampleDoc(), width: 816, height: 1056 };
    await renderFrame(page, { frame: 0, size: { width: 495, height: 640 }, sources: [], type: "image/jpeg", quality: 0.8 }, deps);
    expect(calls.filter(([name]) => name === "setTransform")).toEqual([["setTransform", 495 / 816, 0, 0, 640 / 1056, 0, 0]]);
  });

  it("names what failed: the canvas, a file that could not be read, or a picture that could not be decoded", async () => {
    const request = saveFrameRequest(sampleDoc(), 45, TALL, planExportMedia(sampleDoc(), lib()));
    expect(await renderFrame(sampleDoc(), request, setup({ readFile: vi.fn(async () => null) }).deps)).toEqual({ kind: "failed", why: "read" });
    expect(await renderFrame(sampleDoc(), request, setup({ decodeVideo: vi.fn(async () => null) }).deps)).toEqual({ kind: "failed", why: "decode" });
    // A file that goes away while it is decoded (another tab's cache removed it) is a file that could not be read.
    const gone = vi.fn(async () => { throw new DOMException("gone", "NotReadableError"); });
    expect(await renderFrame(sampleDoc(), request, setup({ decodeVideo: gone }).deps)).toEqual({ kind: "failed", why: "read" });
    const broken = setup({ makeCanvas: vi.fn(() => { throw new Error("no canvas"); }) });
    expect(await renderFrame(sampleDoc(), request, broken.deps)).toEqual({ kind: "failed", why: "canvas" });
    expect(broken.deps.readFile).not.toHaveBeenCalled();
  });

  it("a canvas that gives no picture, or an empty one, is a canvas failure", async () => {
    for (const blob of [null, new Blob([])]) {
      const { ctx } = fakeCtx();
      const { deps } = setup({ makeCanvas: vi.fn((): FrameCanvas => ({ getContext: () => ctx, toBlob: (done) => done(blob) })) });
      expect(await renderFrame(sampleDoc(), { frame: 0, size: TALL, sources: [], type: "image/png" }, deps)).toEqual({ kind: "failed", why: "canvas" });
    }
  });

  it("rejects when the fonts do not load, after closing every decoded picture", async () => {
    const d = sampleDoc();
    d.tracks[0].clips = [video("i1", 0, 30, { type: "image", assetId: "b" })];
    const image = assetView({ id: "b", kind: "image", originalFileId: "orig-b", previewStatus: "none", previewFileId: null });
    const request = saveFrameRequest(d, 10, { width: 1080, height: 1920 }, planExportMedia(d, lib([image])));
    const closed: string[] = [];
    // the image takes a turn of the event loop, so the font rejection lands while it is still decoding
    const slowImage = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      return { image: { close: () => closed.push("image") } as unknown as ImageBitmap, width: 400, height: 300 };
    });
    const { deps } = setup({ loadFonts: vi.fn(async () => { throw new Error("font"); }), decodeImage: slowImage });
    await expect(renderFrame(d, request, deps)).rejects.toThrow("font");
    expect(closed).toEqual(["image"]);
  });

  it("leaves no font rejection unhandled while the pictures decode", async () => {
    // Vitest forgives a rejection handled later, and a vi.fn handles its own result, so this listens for Node's own
    // report of it, and the fonts are loaded by a plain function.
    const unhandled: unknown[] = [];
    const listen = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listen);
    try {
      const slowVideo = vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        return { image: VIDEO_FRAME, width: 720, height: 1280 };
      });
      const { deps } = setup({ loadFonts: async () => { throw new Error("font"); }, decodeVideo: slowVideo });
      const request = saveFrameRequest(sampleDoc(), 45, TALL, planExportMedia(sampleDoc(), lib()));
      await expect(renderFrame(sampleDoc(), request, deps)).rejects.toThrow("font");
    } finally {
      process.off("unhandledRejection", listen);
    }
    expect(unhandled).toEqual([]);
  });
});

describe("the canvases a picture drawn apart from the preview works on", () => {
  // Every OffscreenCanvas made, by its size. None has a graphics card, so nothing goes to a finisher.
  let made: string[] = [];
  class CountedCanvas {
    constructor(
      public width: number,
      public height: number,
    ) {
      made.push(`${width}x${height}`);
    }
    getContext(kind: string) {
      if (kind !== "2d") return null;
      const { ctx } = fakeCtx();
      (ctx as unknown as { canvas: unknown }).canvas = this;
      return ctx;
    }
  }
  const frameOf = (width: number, height: number) => {
    const { ctx } = fakeCtx();
    (ctx as unknown as { canvas: unknown }).canvas = { width, height };
    return ctx;
  };
  const begin = () => {
    vi.stubGlobal("OffscreenCanvas", CountedCanvas);
    releaseKeptCanvases();
    made = [];
  };
  afterEach(() => {
    releaseKeptCanvases();
    vi.unstubAllGlobals();
  });
  // A saved frame at twice the preview's size, drawn as Save frame draws it.
  const save = (doc: TimelineDoc, sources: ResolvedSource[] = []) => {
    const { deps } = setup({
      makeCanvas: vi.fn(() => ({ getContext: () => frameOf(1080, 1920), toBlob: (done: (blob: Blob | null) => void) => done(PNG) }) as FrameCanvas),
      decodeVideo: vi.fn(async () => sources.shift()!),
    });
    const wanted = sources.map((_, i) => ({ clipId: `v${i}`, kind: "video" as const, fileId: "f", seconds: 0, stillId: null, blend: true as const }));
    return renderFrame(doc, { frame: 5, size: { width: 1080, height: 1920 }, sources: wanted, type: "image/png" }, deps);
  };

  it("a saved frame draws on layers of its own and keeps none: the preview's stay at the preview's size", async () => {
    begin();
    const d = docWithCaptions("short_9x16");
    // A glowing title, painted on a layer of its own before it joins the frame.
    d.tracks[1].clips = [text("t", 0, 30, { style: { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center", glowColor: "#ff00ff", glowSize: 40 } })];
    const preview = () => drawFrame(frameOf(540, 960) as Ctx2D, d, 5);
    preview();
    expect(made).toEqual(["540x960"]);
    expect((await save(d)).kind).toBe("picture");
    expect(made).toEqual(["540x960", "1080x1920"]);
    // The preview's next frame finds its own layer as it left it, and the saved frame's is gone with it.
    preview();
    expect(made).toEqual(["540x960", "1080x1920"]);
    await save(d);
    expect(made).toEqual(["540x960", "1080x1920", "1080x1920"]);
  });

  it("a saved frame of smooth slow motion mixes its two frames on a canvas of its own, and the preview's mixed pictures keep theirs", async () => {
    begin();
    const d = docWithCaptions("short_9x16");
    const picture = (width: number, height: number): ResolvedSource => ({ image: VIDEO_FRAME, width, height, next: { image: VIDEO_FRAME, mix: 0.5 } });
    d.tracks[0].clips = [video("v0", 0, 30, { speed: 0.5 })];
    // The preview mixes pictures of three sizes in turn, as many as it keeps.
    for (const [width, height] of [[1280, 720], [640, 360], [960, 540]]) drawFrame(frameOf(540, 960) as Ctx2D, d, 5, { resolveSource: () => picture(width, height), finish: null });
    expect(made).toEqual(["1280x720", "640x360", "960x540"]);
    await save(d, [picture(3840, 2160)]);
    expect(made.slice(3)).toEqual(["3840x2160"]);
    // The first of the three is still kept: the saved frame's own did not push it out.
    drawFrame(frameOf(540, 960) as Ctx2D, d, 5, { resolveSource: () => picture(1280, 720), finish: null });
    expect(made).toHaveLength(4);
  });

  it("closing the editor lets go of what the preview's frames kept: the next frame makes its own again", () => {
    begin();
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [text("t", 0, 30, { style: { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center", glowColor: "#ff00ff", glowSize: 40 } })];
    drawFrame(frameOf(540, 960) as Ctx2D, d, 5);
    drawFrame(frameOf(540, 960) as Ctx2D, d, 5);
    expect(made).toEqual(["540x960"]);
    releaseKeptCanvases();
    drawFrame(frameOf(540, 960) as Ctx2D, d, 5);
    expect(made).toEqual(["540x960", "540x960"]);
  });
});
