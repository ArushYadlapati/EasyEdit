// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeImage, decodeVideoFrame } from "@/components/editor/media/frame-decode";
import { PREVIEW_SHEET_SOURCE_MAX_SIDE, browserPreviewSheetDeps } from "@/components/editor/preview-sheet-deps";
import { renderPreviewSheet } from "@/lib/editor/preview-sheet";
import { sampleDoc } from "../editor/fixtures";
import { assetView, pretendMediaServices } from "../helpers/media-services";

// The page's decoders, replaced so a test can read the size each picture was asked for at.
vi.mock("@/components/editor/media/frame-decode", () => ({ decodeImage: vi.fn(), decodeVideoFrame: vi.fn() }));

afterEach(() => {
  vi.mocked(decodeImage).mockReset();
  vi.mocked(decodeVideoFrame).mockReset();
});

describe("browserPreviewSheetDeps", () => {
  it("decodes every picture no larger than 640 on its long side", async () => {
    expect(PREVIEW_SHEET_SOURCE_MAX_SIDE).toBe(640);
    const picture = { image: {} as ImageBitmap, width: 640, height: 360 };
    vi.mocked(decodeImage).mockResolvedValue(picture);
    vi.mocked(decodeVideoFrame).mockResolvedValue(picture);
    const deps = browserPreviewSheetDeps(pretendMediaServices([]));
    const blob = new Blob(["x"]);
    expect(await deps.decodeVideo(blob, 1.5, "c1")).toBe(picture);
    expect(await deps.decodeImage(blob)).toBe(picture);
    expect(decodeVideoFrame).toHaveBeenCalledWith(blob, 1.5, 640);
    expect(decodeImage).toHaveBeenCalledWith(blob, 640);
  });

  it("a clip whose slow motion is smoothed is decoded as two frames, at the same size", async () => {
    const picture = { image: {} as ImageBitmap, width: 640, height: 360 };
    vi.mocked(decodeVideoFrame).mockResolvedValue(picture);
    const deps = browserPreviewSheetDeps(pretendMediaServices([]));
    const blob = new Blob(["x"]);
    expect(await deps.decodeVideo(blob, 0.5, "c1", true)).toBe(picture);
    expect(decodeVideoFrame).toHaveBeenCalledWith(blob, 0.5, 640, true);
  });

  it("a decode that throws answers null", async () => {
    vi.mocked(decodeImage).mockRejectedValue(new Error("not an image"));
    vi.mocked(decodeVideoFrame).mockRejectedValue(new Error("no decoder"));
    const deps = browserPreviewSheetDeps(pretendMediaServices([]));
    expect(await deps.decodeImage(new Blob(["x"]))).toBeNull();
    expect(await deps.decodeVideo(new Blob(["x"]), 0.5, "c1")).toBeNull();
  });

  it("the library, the files and the canvas are the thumbnail's own: the page's, with a canvas never added to it", async () => {
    const media = pretendMediaServices([assetView()]);
    const deps = browserPreviewSheetDeps(media);
    expect(deps.library()).toBe(media.library.getState());
    const blob = new Blob(["frame"]);
    vi.spyOn(media.files, "get").mockResolvedValueOnce({ ok: true, blob });
    expect(await deps.readFile("prev-a")).toBe(blob);
    const canvas = deps.makeCanvas(180, 320) as HTMLCanvasElement;
    expect([canvas.width, canvas.height, canvas.isConnected]).toEqual([180, 320, false]);
  });

  it("in a page without a 2D canvas a sheet reads no file and makes no picture", async () => {
    const media = pretendMediaServices([assetView()]);
    const get = vi.spyOn(media.files, "get");
    expect(await renderPreviewSheet(sampleDoc(), browserPreviewSheetDeps(media))).toEqual({ kind: "skip" });
    expect(get).not.toHaveBeenCalled();
  });
});
