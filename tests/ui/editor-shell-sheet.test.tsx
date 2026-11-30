// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import { EditorShell } from "@/components/editor/editor-shell";
import { createMediaServices } from "@/components/editor/media/media-context";
import { browserPreviewSheetDeps } from "@/components/editor/preview-sheet-deps";
import { browserThumbnailDeps } from "@/components/editor/thumbnail-deps";
import type { FrameCanvas } from "@/lib/editor/frame-render";
import { previewSheetFrames, type PreviewSheetDeps } from "@/lib/editor/preview-sheet";
import { PREVIEW_SHEET_SPREAD_MS, startPreviewSheetTrigger } from "@/lib/editor/preview-sheet-trigger";
import type { EditorInit } from "@/lib/editor/types";
import { sampleDoc } from "../editor/fixtures";
import { act, cleanup, fireEvent, render, screen } from "../helpers/dom";
import { assetView, pretendMediaServices } from "../helpers/media-services";
import { fakeCtx } from "../render/fake-ctx";

// The real media services, wrapped so a test can hand the shell its own for one render.
vi.mock("@/components/editor/media/media-context", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/editor/media/media-context")>();
  return { ...real, createMediaServices: vi.fn(real.createMediaServices) };
});
// The real contact sheet trigger and both pictures' page deps, wrapped so a test can read what the shell gave them or
// hand it its own.
vi.mock("@/lib/editor/preview-sheet-trigger", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/editor/preview-sheet-trigger")>();
  return { ...real, startPreviewSheetTrigger: vi.fn(real.startPreviewSheetTrigger) };
});
vi.mock("@/components/editor/preview-sheet-deps", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/editor/preview-sheet-deps")>();
  return { ...real, browserPreviewSheetDeps: vi.fn(real.browserPreviewSheetDeps) };
});
vi.mock("@/components/editor/thumbnail-deps", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/components/editor/thumbnail-deps")>();
  return { ...real, browserThumbnailDeps: vi.fn(real.browserThumbnailDeps) };
});

const SPACE = { id: "s1", slug: "seattle-solvers", storageReady: true };
const initial = (): EditorInit => ({ projectId: "p1", name: "Qual recap", doc: sampleDoc(), version: 5, me: { id: "u1", name: "Ada" }, canEdit: true });

// The projects API as the shell's fetch sees it: every post of edits is the next version, a picture is kept, and the
// stored sheet's version (sheet; null: none) is what a sheet sent last made it.
function stubServer(sheet: number | null = null) {
  const requests: string[] = [];
  let version = 5;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    requests.push(`${method} ${url}`);
    if (url.endsWith("/presence") && method === "POST") return Response.json({ version, peers: [], spaceId: "s1" });
    if (url.includes("/presence?") && method === "DELETE") return new Response(null, { status: 204 });
    if (url.endsWith("/preview-sheet/version")) return Response.json({ version: sheet });
    if (method === "PUT" && url.includes("/preview-sheet?")) sheet = Number(new URL(url, "http://x").searchParams.get("v"));
    if (method === "PUT") return Response.json({ saved: true });
    if (method === "POST") return Response.json({ version: ++version, ops: [], inverse: [] });
    if (url.endsWith("/version")) return Response.json({ version, spaceId: "s1" });
    return Response.json({ version, entries: [], hasMore: false });
  });
  return { requests, puts: () => requests.filter((r) => r.startsWith("PUT")) };
}

// The page's side of drawing either picture, with everything succeeding: a ready video asset "a", files that read,
// decodes that answer, and canvases whose context records and whose toBlob answers a JPEG.
const JPEG = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
function fakeDeps() {
  const frame = { image: {} as CanvasImageSource, width: 640, height: 360 };
  const makeCanvas = vi.fn((): FrameCanvas => ({ getContext: () => fakeCtx().ctx, toBlob: (done) => done(JPEG) }));
  return {
    library: () => ({ assets: { a: assetView() }, loaded: true }),
    readFile: async (fileId: string) => new Blob([fileId]),
    decodeVideo: async () => frame,
    decodeImage: async () => frame,
    loadFonts: async () => {},
    resolveFont: (f: string) => f,
    makeCanvas,
  } satisfies PreviewSheetDeps;
}

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const after = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const addTitle = () => act(() => fireEvent.click(screen.getByRole("button", { name: "Add title" })));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(startPreviewSheetTrigger).mockReset();
  vi.mocked(browserPreviewSheetDeps).mockReset();
  vi.mocked(browserThumbnailDeps).mockReset();
  localStorage.clear();
});

it("the editor starts one contact sheet trigger with the stored sheet's version", () => {
  stubServer();
  const { unmount } = render(<EditorShell space={SPACE} initial={{ ...initial(), thumbnailVersion: 5, previewSheetVersion: 3 }} />);
  expect(startPreviewSheetTrigger).toHaveBeenCalledTimes(1);
  expect(startPreviewSheetTrigger).toHaveBeenCalledWith(expect.objectContaining({ storedVersion: 3 }));
  unmount();
  render(<EditorShell space={SPACE} initial={{ ...initial(), thumbnailVersion: 5 }} />);
  expect(vi.mocked(startPreviewSheetTrigger).mock.calls.at(-1)![0].storedVersion).toBeNull();
});

it("a saved change is drawn as a sheet and sent once, six seconds later, after the dashboard picture", async () => {
  const sheet = fakeDeps();
  vi.mocked(browserPreviewSheetDeps).mockReturnValue(sheet);
  vi.mocked(browserThumbnailDeps).mockReturnValue(fakeDeps());
  const server = stubServer();
  render(<EditorShell space={SPACE} initial={{ ...initial(), thumbnailVersion: 5, previewSheetVersion: 5 }} />);
  await addTitle();
  await after(4_000);
  await flush();
  expect(server.puts()).toEqual(["PUT /api/projects/p1/thumbnail?v=6"]);
  expect(sheet.makeCanvas).not.toHaveBeenCalled();
  await after(1_999);
  expect(sheet.makeCanvas).not.toHaveBeenCalled();
  await after(1);
  await flush();
  await flush();
  expect(server.puts()).toHaveLength(2);
  const sent = new URL(server.puts()[1].slice("PUT ".length), "http://x");
  expect(sent.pathname).toBe("/api/projects/p1/preview-sheet");
  expect(sent.searchParams.get("v")).toBe("6");
  // The project as saved: the sample's clips and the new title, 9:16, so four frames to a row.
  const plan = JSON.parse(sent.searchParams.get("plan")!);
  expect(plan).toMatchObject({ fps: 30, columns: 4, markers: [] });
  expect(plan.frames).toHaveLength(12);
  // Twelve tiles and the sheet, with a strip under each row of tiles for their times.
  expect(sheet.makeCanvas).toHaveBeenCalledTimes(13);
  expect(sheet.makeCanvas.mock.calls.at(-1)).toEqual([720, 3 * (320 + 22)]);
  await after(60_000);
  expect(server.puts()).toHaveLength(2);
});

it("on open, a project whose stored sheet is older gets a new one, and one whose sheet is this version's does not", async () => {
  vi.mocked(browserPreviewSheetDeps).mockReturnValue(fakeDeps());
  const server = stubServer(4);
  const { unmount } = render(<EditorShell space={SPACE} initial={{ ...initial(), thumbnailVersion: 5, previewSheetVersion: 4 }} />);
  // Not saved in this tab, so it asks first, at most PREVIEW_SHEET_SPREAD_MS later.
  await after(6_000 + PREVIEW_SHEET_SPREAD_MS);
  await flush();
  expect(server.requests).toContain("GET /api/projects/p1/preview-sheet/version");
  expect(server.puts().map((r) => r.split("&")[0])).toEqual(["PUT /api/projects/p1/preview-sheet?v=5"]);
  const frames = JSON.parse(new URL(server.puts()[0].slice(4), "http://x").searchParams.get("plan")!).frames;
  expect(frames).toEqual(previewSheetFrames(sampleDoc()).frames);
  unmount();

  const again = stubServer();
  render(<EditorShell space={SPACE} initial={{ ...initial(), thumbnailVersion: 5, previewSheetVersion: 5 }} />);
  await after(60_000);
  expect(again.puts()).toEqual([]);
});

it("a version not saved in this tab whose sheet another tab has sent already is not drawn or sent again", async () => {
  const sheet = fakeDeps();
  vi.mocked(browserPreviewSheetDeps).mockReturnValue(sheet);
  const server = stubServer(5);
  render(<EditorShell space={SPACE} initial={{ ...initial(), thumbnailVersion: 5, previewSheetVersion: 4 }} />);
  await after(60_000);
  expect(server.requests.filter((r) => r.includes("/preview-sheet"))).toEqual(["GET /api/projects/p1/preview-sheet/version"]);
  expect(sheet.makeCanvas).not.toHaveBeenCalled();
});

it("someone who may only watch draws no sheet", async () => {
  const sheet = fakeDeps();
  vi.mocked(browserPreviewSheetDeps).mockReturnValue(sheet);
  const server = stubServer();
  render(<EditorShell space={SPACE} initial={{ ...initial(), canEdit: false }} />);
  await after(60_000);
  expect(server.puts()).toEqual([]);
  expect(sheet.makeCanvas).not.toHaveBeenCalled();
});

it("leaving before the sheet is drawn sends none, and it stops before the media services close", async () => {
  const sheet = fakeDeps();
  vi.mocked(browserPreviewSheetDeps).mockReturnValue(sheet);
  const server = stubServer();
  const services = pretendMediaServices([assetView()]);
  const dispose = vi.spyOn(services, "dispose");
  vi.mocked(createMediaServices).mockReturnValueOnce(services);
  const realStart = vi.mocked(startPreviewSheetTrigger).getMockImplementation()!;
  let stop: Mock<() => void> | undefined;
  vi.mocked(startPreviewSheetTrigger).mockImplementationOnce((deps) => (stop = vi.fn(realStart(deps))));
  const { unmount } = render(<EditorShell space={SPACE} initial={{ ...initial(), thumbnailVersion: 5 }} />);
  await after(5_999);
  unmount();
  await after(60_000);
  expect(server.puts()).toEqual([]);
  expect(sheet.makeCanvas).not.toHaveBeenCalled();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(stop!.mock.invocationCallOrder[0]).toBeLessThan(dispose.mock.invocationCallOrder[0]);
});
