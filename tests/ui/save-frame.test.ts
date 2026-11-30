// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { exportMediaDeps } from "@/components/editor/export/browser-deps";
import { savePageFrame, type SaveFrameIO } from "@/components/editor/export/save-frame";
import type { MediaFiles } from "@/lib/media/media-files";
import type { AssetView } from "@/lib/media/types";
import type { Clip } from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";
import { assetView, pretendMediaServices, unreachableLibrary } from "../helpers/media-services";
import { fakeCtx } from "../render/fake-ctx";

const PNG = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });
const TALL = { width: 1080, height: 1920 };
const NAME = "Qual recap frame 000045.png";

function setup(assets: AssetView[] = [assetView()], over: Partial<SaveFrameIO> = {}, get?: MediaFiles["get"]) {
  const services = pretendMediaServices(assets);
  services.files = { get: get ?? (async (fileId) => ({ ok: true, blob: new File([fileId], fileId) })), put: async () => {} };
  const io = {
    // Typed as the real one, so a test can read the arguments it was called with.
    decodeVideoFrame: vi.fn<SaveFrameIO["decodeVideoFrame"]>(async () => ({ image: {} as CanvasImageSource, width: 720, height: 1280 })),
    decodeImage: vi.fn(async () => ({ image: { close() {} } as unknown as ImageBitmap, width: 400, height: 300 })),
    loadFonts: vi.fn(async () => {}),
    makeCanvas: vi.fn(() => ({ getContext: () => fakeCtx().ctx, toBlob: (done: (blob: Blob | null) => void) => done(PNG) })),
    download: vi.fn(),
    ...over,
  } satisfies SaveFrameIO;
  return { save: savePageFrame(exportMediaDeps(services), io), io };
}

describe("saving a frame from the page", () => {
  it("decodes each picture at the size the frame draws it, and saves the PNG under the name given", async () => {
    const { save, io } = setup();
    await save(sampleDoc(), 45, TALL, NAME);
    expect(io.decodeVideoFrame).toHaveBeenCalledWith(expect.any(Blob), 0.5, expect.any(Function));
    // As the export decodes it: a 4K source under cover in a 1080 × 1920 frame is drawn 1920 tall.
    const rule = vi.mocked(io.decodeVideoFrame).mock.calls[0][2];
    expect(rule({ width: 3840, height: 2160 })).toEqual({ width: 3414, height: 1920 });
    expect(io.makeCanvas).toHaveBeenCalledWith(1080, 1920);
    expect(io.loadFonts).toHaveBeenCalledTimes(1);
    expect(io.download).toHaveBeenCalledWith(PNG, NAME);
  });

  it.each([
    ["a picture that cannot be decoded", { decodeVideoFrame: vi.fn(async () => null) }, "decode"],
    ["a decoder that throws", { decodeVideoFrame: vi.fn(async () => { throw new Error("bad"); }) }, "decode"],
    ["a file that goes away while it is decoded", { decodeVideoFrame: vi.fn(async () => { throw new DOMException("gone", "NotReadableError"); }) }, "media"],
    ["no canvas", { makeCanvas: vi.fn(() => { throw new Error("no canvas"); }) }, "unknown"],
    ["a font that does not load", { loadFonts: vi.fn(async () => { throw new Error("font"); }) }, "font"],
  ] as const)("names what stopped it: %s", async (_name, over, code) => {
    const { save, io } = setup([assetView()], over as Partial<SaveFrameIO>);
    await expect(save(sampleDoc(), 45, TALL, NAME)).rejects.toMatchObject({ name: "ExportError", code });
    expect(io.download).not.toHaveBeenCalled();
  });

  it("decodes a clip whose slow motion is smoothed as two frames, and every other clip as one", async () => {
    const doc = sampleDoc();
    doc.tracks[0].clips[0] = video("c1", 0, 30, { speed: 0.5, frameBlend: true }) as Clip;
    const { save, io } = setup();
    await save(doc, 5, TALL, NAME);
    expect(io.decodeVideoFrame).toHaveBeenCalledWith(expect.any(Blob), 2.5 / 30, expect.any(Function), true);
    await save(doc, 45, TALL, NAME);
    expect(io.decodeVideoFrame).toHaveBeenLastCalledWith(expect.any(Blob), 0.5, expect.any(Function));
  });

  it("draws smoothed footage with more frames than its copy keeps from the original, or from the copy when the original cannot be drawn here", async () => {
    const doc = sampleDoc();
    doc.tracks[0].clips[0] = video("c1", 0, 30, { speed: 0.25, frameBlend: true }) as Clip;
    const services = pretendMediaServices([assetView({ fps: 120 })]);
    services.files = { get: async (fileId) => ({ ok: true, blob: new File([fileId], fileId) }), put: async () => {} };
    // The export asks whether an original can be drawn as it should look (it may be high dynamic range); so does this.
    const saved = async (drawable: boolean) => {
      const { io } = setup();
      const asked: string[] = [];
      const decodable = async (file: Blob) => {
        asked.push(await file.text());
        return drawable;
      };
      await savePageFrame({ ...exportMediaDeps(services), decodable }, io)(doc, 5, TALL, NAME);
      expect(io.download).toHaveBeenCalledTimes(1);
      return { asked, decoded: await Promise.all(vi.mocked(io.decodeVideoFrame).mock.calls.map(([blob]) => blob.text())) };
    };
    expect(await saved(true)).toEqual({ asked: ["orig-a"], decoded: ["orig-a"] });
    expect(await saved(false)).toEqual({ asked: ["orig-a"], decoded: ["prev-a"] });
  });

  it("refuses while media waits, and when a file or the library cannot be read", async () => {
    await expect(setup([assetView({ status: "uploading" })]).save(sampleDoc(), 45, TALL, NAME)).rejects.toMatchObject({ code: "waiting" });
    const offline = setup([assetView()], {}, async () => ({ ok: false, problem: "offline" }));
    await expect(offline.save(sampleDoc(), 45, TALL, NAME)).rejects.toMatchObject({ code: "media" });
    const unasked = savePageFrame(exportMediaDeps({ ...pretendMediaServices([]), library: unreachableLibrary() }), setup().io);
    await expect(unasked(sampleDoc(), 45, TALL, NAME)).rejects.toMatchObject({ code: "media" });
  });
});

// Beyond the brief: rules the tests above do not catch when they are removed.
describe("saving a frame from the page: what it draws with", () => {
  it("decodes an image at the size the frame draws it, and draws the text in the page's fonts", async () => {
    const doc = sampleDoc();
    doc.tracks[0].clips = [video("c1", 0, 120, { type: "image", assetId: "i" }) as Clip];
    const { ctx, calls } = fakeCtx();
    const { save, io } = setup([assetView({ id: "i", kind: "image", originalFileId: "orig-i" })], {
      makeCanvas: vi.fn(() => ({ getContext: () => ctx, toBlob: (done: (blob: Blob | null) => void) => done(PNG) })),
    });
    document.documentElement.style.setProperty("--font-geist-sans", "GeistLoaded");
    try {
      await save(doc, 45, TALL, NAME);
    } finally {
      document.documentElement.style.removeProperty("--font-geist-sans");
    }
    expect(io.decodeImage).toHaveBeenCalledWith(expect.any(Blob), expect.any(Function));
    // A 4000 × 3000 photo under cover is drawn 1920 tall, so 2560 × 1920: more than the frame's long side allowed.
    const rule = vi.mocked(io.decodeImage).mock.calls[0][1];
    expect(rule({ width: 4000, height: 3000 })).toEqual({ width: 2560, height: 1920 });
    expect(calls.some(([name, value]) => name === "set font" && String(value).includes("GeistLoaded"))).toBe(true);
    expect(io.download).toHaveBeenCalledWith(PNG, NAME);
  });

  it("calls a fault while drawing no font failure", async () => {
    const broken = new Proxy(fakeCtx().ctx, {
      get: (target, key) => (key === "fillRect" ? () => { throw new Error("draw"); } : Reflect.get(target, key)),
    });
    const { save, io } = setup([assetView()], {
      makeCanvas: vi.fn(() => ({ getContext: () => broken, toBlob: (done: (blob: Blob | null) => void) => done(PNG) })),
    });
    await expect(save(sampleDoc(), 45, TALL, NAME)).rejects.toMatchObject({ name: "ExportError", code: "unknown" });
    expect(io.download).not.toHaveBeenCalled();
  });
});
