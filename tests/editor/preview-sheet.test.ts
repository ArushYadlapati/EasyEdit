import { describe, expect, it, vi, type Mock } from "vitest";
import type { FrameCanvas } from "@/lib/editor/frame-render";
import {
  PREVIEW_SHEET_TILE,
  PREVIEW_SHEET_TRIES,
  planPreviewSheet,
  previewSheetFrames,
  renderPreviewSheet,
  sheetLayout,
  type PreviewSheetDeps,
} from "@/lib/editor/preview-sheet";
import { PLACEHOLDER_LABELS } from "@/lib/media/playback";
import type { AssetView } from "@/lib/media/types";
import { PREVIEW_SHEET_BYTES, PreviewSheetPlan } from "@/lib/projects/preview-sheet-plan";
import { PLACEHOLDER_FILL, type Ctx2D } from "@/lib/render/compositor";
import { thumbnailFrame } from "@/lib/render/thumbnail-frame";
import { DEFAULT_TRANSFORM, createEmptyDoc, type Clip, type TimelineDoc, type Track } from "@/lib/timeline";
import { assetView } from "../helpers/media-services";
import { fakeCtx, type Call } from "../render/fake-ctx";
import { sampleDoc, text, video } from "./fixtures";

const lib = (assets: Record<string, AssetView>, loaded = true) => ({ assets, loaded });
const track = (id: string, kind: Track["kind"], clips: Track["clips"] = []): Track =>
  ({ id, kind, name: id, muted: false, hidden: false, locked: false, clips });
const marker = (id: string, at: number) => ({ id, at, name: "" });

// A 30 fps project that is one text clip from 0, `frames` long: nothing in it needs a file.
function textOnly(frames: number): TimelineDoc {
  const d = createEmptyDoc("short_9x16");
  d.tracks[1].clips = [text("x1", 0, frames)];
  return d;
}

describe("previewSheetFrames", () => {
  it("with no markers: the middles of twelve equal parts, the one nearest the dashboard picture's frame moved onto it", () => {
    const d = textOnly(660);
    expect(thumbnailFrame(d)).toBe(30);
    expect(previewSheetFrames(d)).toEqual({ frames: [30, 82, 137, 192, 247, 302, 357, 412, 467, 522, 577, 632], markers: [] });
    expect(previewSheetFrames(textOnly(1320))).toEqual({ frames: [30, 165, 275, 385, 495, 605, 715, 825, 935, 1045, 1155, 1265], markers: [] });
  });

  it("a marker's frame is always on the sheet, in place of the spread frame nearest to it", () => {
    const d = textOnly(900);
    d.markers = [marker("m1", 400), marker("m2", 7)];
    // Spread: 37, 112, 187, 262, 337, 412 and so on. 7 takes 37's place, the dashboard picture's 30 takes 112's, 400 takes 412's.
    expect(previewSheetFrames(d)).toEqual({ frames: [7, 30, 187, 262, 337, 400, 487, 562, 637, 712, 787, 862], markers: [7, 400] });
  });

  it("frames come out in time order, each once, and never more than twelve", () => {
    const d = textOnly(900);
    d.markers = Array.from({ length: 30 }, (_, i) => marker(`m${i}`, i * 20));
    const { frames, markers } = previewSheetFrames(d);
    expect(frames).toHaveLength(12);
    expect(frames).toEqual([...new Set(frames)].sort((a, b) => a - b));
    expect(PreviewSheetPlan.safeParse({ fps: 30, columns: 4, frames, markers }).success).toBe(true);
  });

  it("with more markers than fit, the twelve added last are the sheet, and the dashboard picture's frame gives up its tile", () => {
    const d = textOnly(900);
    // Added in this order: frames 0, 20, 40 … 580.
    d.markers = Array.from({ length: 30 }, (_, i) => marker(`m${i}`, i * 20));
    const { frames, markers } = previewSheetFrames(d);
    expect(frames).toEqual([360, 380, 400, 420, 440, 460, 480, 500, 520, 540, 560, 580]);
    expect(markers).toEqual(frames);
  });

  it("markers come first: with twelve, every one has its tile and the dashboard picture's frame is left out; with eleven, it keeps the twelfth", () => {
    const d = textOnly(900);
    expect(thumbnailFrame(d)).toBe(30);
    // Twelve markers, the first of them just before the dashboard picture's frame (as a title's build would be).
    const twelve = [25, 62, 150, 217, 232, 287, 339, 385, 412, 460, 501, 583];
    d.markers = twelve.map((at, i) => marker(`m${i}`, at));
    expect(previewSheetFrames(d)).toEqual({ frames: twelve, markers: twelve });
    // Two markers on one frame are one: eleven frames, and the dashboard picture's comes back.
    d.markers = [...twelve.slice(0, 11), 583].map((at, i) => marker(`m${i}`, at === 583 ? 501 : at));
    expect(previewSheetFrames(d)).toEqual({ frames: [25, 30, ...twelve.slice(1, 11)], markers: twelve.slice(0, 11) });
    // A marker on the dashboard picture's frame is one of the twelve, and its tile is there as a marker.
    d.markers = [30, ...twelve.slice(1)].map((at, i) => marker(`m${i}`, at));
    expect(previewSheetFrames(d)).toEqual({ frames: [30, ...twelve.slice(1)], markers: [30, ...twelve.slice(1)] });
  });

  it("a marker on the dashboard picture's frame is one tile, and counts as a marker", () => {
    const d = textOnly(900);
    d.markers = [marker("m1", 30)];
    const { frames, markers } = previewSheetFrames(d);
    expect(frames.filter((f) => f === 30)).toEqual([30]);
    expect(markers).toEqual([30]);
    expect(frames).toHaveLength(12);
  });

  it("two markers on one frame are one tile, and a marker at or past the end is left out", () => {
    const d = textOnly(300);
    d.markers = [marker("m1", 100), marker("m2", 100), marker("m3", 300), marker("m4", 5000)];
    const { frames, markers } = previewSheetFrames(d);
    expect(markers).toEqual([100]);
    expect(frames.every((f) => f < 300)).toBe(true);
    expect(frames).toHaveLength(12);
  });

  it("a project shorter than twelve frames shows each of its frames once", () => {
    expect(previewSheetFrames(textOnly(5))).toEqual({ frames: [0, 1, 2, 3, 4], markers: [] });
    expect(previewSheetFrames(textOnly(1))).toEqual({ frames: [0], markers: [] });
  });

  it("an empty project shows its first frame, markers or not", () => {
    const d = createEmptyDoc("long_16x9");
    expect(previewSheetFrames(d)).toEqual({ frames: [0], markers: [] });
    d.markers = [marker("m1", 0), marker("m2", 90)];
    expect(previewSheetFrames(d)).toEqual({ frames: [0], markers: [] });
  });
});

describe("sheetLayout", () => {
  it("a tall project has four frames to a row, a wide or square one three, each tile the project's shape with a strip under it for its time", () => {
    expect(sheetLayout(12, { width: 1080, height: 1920 }, 320)).toEqual({ columns: 4, rows: 3, tileW: 180, tileH: 320, labelH: 22, width: 720, height: 1026 });
    expect(sheetLayout(12, { width: 1920, height: 1080 }, 320)).toEqual({ columns: 3, rows: 4, tileW: 320, tileH: 180, labelH: 22, width: 960, height: 808 });
    expect(sheetLayout(12, { width: 1080, height: 1080 }, 320)).toEqual({ columns: 3, rows: 4, tileW: 320, tileH: 320, labelH: 22, width: 960, height: 1368 });
    expect(sheetLayout(12, { width: 1080, height: 1350 }, 240)).toEqual({ columns: 4, rows: 3, tileW: 192, tileH: 240, labelH: 20, width: 768, height: 780 });
    expect(sheetLayout(12, { width: 1080, height: 1920 }, 180)).toMatchObject({ labelH: 19 });
  });

  it("fewer frames make fewer columns and rows, and a last row may be part empty", () => {
    expect(sheetLayout(1, { width: 1920, height: 1080 }, 320)).toMatchObject({ columns: 1, rows: 1, width: 320, height: 202 });
    expect(sheetLayout(5, { width: 1920, height: 1080 }, 320)).toMatchObject({ columns: 3, rows: 2 });
    expect(sheetLayout(5, { width: 1080, height: 1920 }, 320)).toMatchObject({ columns: 4, rows: 2 });
    // A project too thin for a label to fit on its picture still has room for the times under it.
    expect(sheetLayout(2, { width: 4096, height: 16 }, 320)).toMatchObject({ columns: 2, rows: 1, tileW: 320, tileH: 1, labelH: 22, height: 23 });
  });

  it("the sheet's sizes", () => {
    expect(PREVIEW_SHEET_TILE).toBe(320);
    expect(PREVIEW_SHEET_TRIES).toEqual([{ tile: 320, quality: 0.8 }, { tile: 320, quality: 0.6 }, { tile: 240, quality: 0.6 }, { tile: 180, quality: 0.6 }]);
    expect(PREVIEW_SHEET_BYTES).toBe(250 * 1024);
  });
});

// One video clip of asset "a" on v1 for the whole of a 12-second, 30 fps project.
function oneVideo(extra: Record<string, unknown> = {}): TimelineDoc {
  const d = createEmptyDoc("short_9x16");
  d.tracks[0].clips = [video("c1", 0, 360, extra)];
  return d;
}

describe("planPreviewSheet", () => {
  it("plans a tile for each frame, with each picture under it from its playback file at its exact second", () => {
    const planned = planPreviewSheet(oneVideo({ in: 60 }), lib({ a: assetView() }));
    if (planned.kind !== "draw") throw new Error("expected a sheet");
    expect(planned.plan).toEqual({ fps: 30, columns: 4, frames: [30, 45, 75, 105, 135, 165, 195, 225, 255, 285, 315, 345], markers: [] });
    expect(planned.tiles.map((tile) => tile.frame)).toEqual(planned.plan.frames);
    expect(planned.tiles[0].sources).toEqual([{ clipId: "c1", kind: "video", fileId: "prev-a", seconds: 3, stillId: "post-a" }]);
    expect(planned.tiles[1].sources).toEqual([{ clipId: "c1", kind: "video", fileId: "prev-a", seconds: 3.5, stillId: "post-a" }]);
    expect(PreviewSheetPlan.safeParse(planned.plan).success).toBe(true);
  });

  it("the plan says which frames are at markers, and a wide project has three columns", () => {
    const d = createEmptyDoc("long_16x9");
    d.tracks[1].clips = [text("x1", 0, 600)];
    d.markers = [marker("m1", 599), marker("m2", 3)];
    const planned = planPreviewSheet(d, lib({}));
    expect(planned).toMatchObject({ kind: "draw", plan: { fps: 30, columns: 3, markers: [3, 599] } });
  });

  it("text alone needs no file, and clips not under a frame are not read for it", () => {
    const d = sampleDoc(); // video until frame 60, text until 120
    const planned = planPreviewSheet(d, lib({ a: assetView() }));
    if (planned.kind !== "draw") throw new Error("expected a sheet");
    for (const tile of planned.tiles) expect(tile.sources.map((s) => s.clipId), `frame ${tile.frame}`).toEqual(tile.frame < 30 ? ["c1"] : tile.frame < 60 ? ["c2"] : []);
  });

  it("waits while any picture on the sheet uploads, has its preview made, or the library has not loaded", () => {
    expect(planPreviewSheet(oneVideo(), lib({ a: assetView({ status: "uploading" }) }))).toEqual({ kind: "wait" });
    expect(planPreviewSheet(oneVideo(), lib({ a: assetView({ previewStatus: "pending", previewFileId: null }) }))).toEqual({ kind: "wait" });
    expect(planPreviewSheet(oneVideo(), lib({}, false))).toEqual({ kind: "wait" });
    // Only the last second of the project uses the uploading file: still a wait, since a tile lands there.
    const d = oneVideo();
    d.tracks[0].clips = [video("c1", 0, 330), video("c2", 330, 30, { assetId: "u" })];
    expect(planPreviewSheet(d, lib({ a: assetView(), u: assetView({ id: "u", status: "uploading" }) }))).toEqual({ kind: "wait" });
  });

  it("a removed or missing file is drawn as its placeholder, so the rest of the project can still be seen, and the plan says where", () => {
    const noStill = assetView({ previewStatus: "failed", previewFileId: null, sizeBytes: 300 * 1024 * 1024, posterFileId: null });
    const lost: Record<string, AssetView>[] = [{ a: assetView({ removed: true }) }, {}, { a: noStill }];
    for (const assets of lost) {
      const planned = planPreviewSheet(oneVideo(), lib(assets));
      if (planned.kind !== "draw") throw new Error("expected a sheet");
      expect(planned.tiles.every((tile) => tile.sources.length === 0 && tile.missing)).toBe(true);
      expect(planned.plan.missing).toEqual(planned.plan.frames);
      expect(planned.plan.stills).toBeUndefined();
      expect(PreviewSheetPlan.safeParse(planned.plan).success).toBe(true);
    }
  });

  it("a video with no preview copy uses its still, and the plan says those frames show a still, not their moment", () => {
    const large = assetView({ previewStatus: "failed", previewFileId: null, sizeBytes: 300 * 1024 * 1024 });
    const planned = planPreviewSheet(oneVideo(), lib({ a: large }));
    if (planned.kind !== "draw") throw new Error("expected a sheet");
    expect(planned.tiles[0].sources).toEqual([{ clipId: "c1", kind: "video", fileId: null, seconds: 1, stillId: "post-a" }]);
    expect(planned.plan.stills).toEqual(planned.plan.frames);
    expect(planned.plan.missing).toBeUndefined();
  });

  it("a clip whose slow motion is smoothed is asked for as two frames, as the dashboard picture asks for it, and its still as one", () => {
    const planned = planPreviewSheet(oneVideo({ speed: 0.5, frameBlend: true }), lib({ a: assetView() }));
    if (planned.kind !== "draw") throw new Error("expected a sheet");
    expect(planned.tiles[0].sources).toEqual([{ clipId: "c1", kind: "video", fileId: "prev-a", seconds: 0.5, stillId: "post-a", blend: true }]);
    const plain = planPreviewSheet(oneVideo({ speed: 0.5 }), lib({ a: assetView() }));
    if (plain.kind !== "draw") throw new Error("expected a sheet");
    expect(plain.tiles[0].sources[0]).not.toHaveProperty("blend");
    const large = assetView({ previewStatus: "failed", previewFileId: null, sizeBytes: 300 * 1024 * 1024 });
    const still = planPreviewSheet(oneVideo({ speed: 0.5, frameBlend: true }), lib({ a: large }));
    if (still.kind !== "draw") throw new Error("expected a sheet");
    expect(still.tiles[0].sources).toEqual([{ clipId: "c1", kind: "video", fileId: null, seconds: 0.5, stillId: "post-a" }]);
  });

  it("a sheet with every picture in place names no stand-ins at all, so its plan is as it always was", () => {
    const planned = planPreviewSheet(oneVideo(), lib({ a: assetView() }));
    if (planned.kind !== "draw") throw new Error("expected a sheet");
    expect(Object.keys(planned.plan)).toEqual(["fps", "columns", "frames", "markers"]);
    expect(planned.tiles.every((tile) => !tile.missing)).toBe(true);
  });

  it("an invisible clip or one on a hidden track is neither read nor waited for", () => {
    const invisible = oneVideo({ transform: { ...DEFAULT_TRANSFORM, opacity: 0 } });
    const hidden = oneVideo();
    hidden.tracks[0].hidden = true;
    for (const d of [invisible, hidden]) {
      const planned = planPreviewSheet(d, lib({ a: assetView({ status: "uploading" }) }));
      if (planned.kind !== "draw") throw new Error("expected a sheet");
      expect(planned.tiles.every((tile) => tile.sources.length === 0)).toBe(true);
    }
  });

  it("a crossfade's outgoing clip is a source past its out point", () => {
    const d = createEmptyDoc("short_9x16");
    d.tracks[0].clips = [video("A", 0, 100, { in: 30 }), video("B", 100, 260, { assetId: "b", transitionIn: { kind: "crossfade", frames: 40 } })];
    d.markers = [marker("m1", 110)];
    const planned = planPreviewSheet(d, lib({ a: assetView(), b: assetView({ id: "b", previewFileId: "prev-b" }) }));
    if (planned.kind !== "draw") throw new Error("expected a sheet");
    const tile = planned.tiles.find((t) => t.frame === 110)!;
    expect(tile.sources).toMatchObject([{ clipId: "A", fileId: "prev-a", seconds: (30 + 110) / 30 }, { clipId: "B", fileId: "prev-b", seconds: 10 / 30 }]);
  });

  it("a nest's clips are read where the nest plays them, under the ids the nest draws them by", () => {
    const d = createEmptyDoc("short_9x16");
    const inner = video("in1", 0, 90, { in: 30 });
    d.tracks[0].clips = [
      { id: "n1", type: "nest", name: "Nest", start: 60, duration: 60, in: 15, volume: 1, transform: { ...DEFAULT_TRANSFORM }, tracks: [track("nv", "video", [inner])] } as unknown as Clip,
    ];
    d.markers = [marker("m1", 70)];
    const planned = planPreviewSheet(d, lib({ a: assetView() }));
    if (planned.kind !== "draw") throw new Error("expected a sheet");
    const tile = planned.tiles.find((t) => t.frame === 70)!;
    expect(tile.sources).toHaveLength(1);
    // Project frame 70 is the nest's frame 25, and the clip starts 30 frames into its file.
    expect(tile.sources[0]).toMatchObject({ kind: "video", fileId: "prev-a", seconds: (30 + 25) / 30 });
    expect(tile.sources[0].clipId).toBe("n1/in1");
  });
});

const PNG = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" });
const VIDEO_FRAME = { tag: "video frame" } as unknown as CanvasImageSource;

type TestDeps = {
  library: PreviewSheetDeps["library"];
  readFile: Mock<PreviewSheetDeps["readFile"]>;
  decodeVideo: Mock<PreviewSheetDeps["decodeVideo"]>;
  decodeImage: Mock<PreviewSheetDeps["decodeImage"]>;
  loadFonts: Mock<PreviewSheetDeps["loadFonts"]>;
  resolveFont: PreviewSheetDeps["resolveFont"];
  makeCanvas: Mock<PreviewSheetDeps["makeCanvas"]>;
};

// Every canvas the render asked for, in order: its size, what was drawn on it, and each toBlob's type and quality.
type Made = { width: number; height: number; calls: Call[]; encoded: [type: string, quality: number | undefined][] };
let made: Made[] = [];
// The tiles' pictures as they come back from being decoded: one object each, so a test can tell them apart.
let tiles: { image: { close: Mock<() => void> }; width: number; height: number }[] = [];

const jpegOf = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });

// `sheets`: what each encode of the whole sheet answers, in turn; the last one again after that. A tile's canvas
// always answers a PNG.
function deps(over: Partial<TestDeps> = {}, sheets: (Blob | null)[] = [jpegOf(1000)]): TestDeps {
  made = [];
  tiles = [];
  let sheetAt = 0;
  return {
    library: () => ({ assets: { a: assetView() }, loaded: true }),
    readFile: vi.fn(async (fileId: string) => new Blob([fileId])),
    decodeVideo: vi.fn(async () => ({ image: VIDEO_FRAME, width: 640, height: 360 })),
    // A drawn tile read back as a picture, or a library still.
    decodeImage: vi.fn(async () => {
      const tile = { image: { close: vi.fn() }, width: 180, height: 320 };
      tiles.push(tile);
      return tile as unknown as { image: CanvasImageSource; width: number; height: number };
    }),
    loadFonts: vi.fn(async () => {}),
    resolveFont: (f) => `"${f}"`,
    makeCanvas: vi.fn((width: number, height: number): FrameCanvas => {
      const { ctx, calls } = fakeCtx();
      const canvas: Made = { width, height, calls, encoded: [] };
      made.push(canvas);
      return {
        getContext: () => ctx as Ctx2D,
        toBlob: (done, type, quality) => {
          canvas.encoded.push([type, quality]);
          if (type === "image/png") return done(PNG);
          done(sheets[Math.min(sheetAt++, sheets.length - 1)]);
        },
      };
    }),
    ...over,
  };
}

const sheetCanvases = () => made.filter((canvas) => canvas.encoded.some(([type]) => type === "image/jpeg"));
const drawn = (canvas: Made) => canvas.calls.filter(([name]) => name === "drawImage");
const labels = (canvas: Made) => canvas.calls.filter(([name]) => name === "fillText").map(([, label]) => label);

describe("renderPreviewSheet", () => {
  it("draws each frame small with the real compositor, then all of them on one sheet with their times, as a JPEG", async () => {
    const d = deps();
    const doc = sampleDoc(); // 9:16, video to frame 60, text to frame 120
    const result = await renderPreviewSheet(doc, d);
    if (result.kind !== "picture") throw new Error(`expected a picture, got ${result.kind}`);
    const frames = previewSheetFrames(doc).frames;
    expect(result.plan).toEqual({ fps: 30, columns: 4, frames, markers: [] });
    expect(frames).toHaveLength(12);
    expect(result.jpeg.size).toBe(1000);

    // Twelve tiles of 180 × 320, each a whole frame of the project scaled down, then the sheet of 4 × 3 of them, each
    // with a strip 22 pixels high under it.
    expect(made.map((canvas) => [canvas.width, canvas.height])).toEqual([...frames.map(() => [180, 320]), [720, 1026]]);
    for (const canvas of made.slice(0, 12)) {
      expect(canvas.calls.filter(([name]) => name === "setTransform")[0]).toEqual(["setTransform", 1 / 6, 0, 0, 1 / 6, 0, 0]);
      expect(canvas.encoded).toEqual([["image/png", undefined]]);
    }
    const sheet = made[12];
    expect(sheet.encoded).toEqual([["image/jpeg", 0.8]]);
    expect(drawn(sheet).map(([, image, x, y, w, h]) => [tiles.findIndex((tile) => tile.image === image), x, y, w, h])).toEqual(
      frames.map((_, i) => [i, (i % 4) * 180, Math.floor(i / 4) * 342, 180, 320]),
    );
    expect(labels(sheet)).toEqual(frames.map((frame) => `${(frame / 30).toFixed(2)}s`));
  });

  it("each tile is drawn at its own frame, from that frame's second of the file", async () => {
    const d = deps();
    await renderPreviewSheet(oneVideo({ in: 60 }), d);
    const frames = previewSheetFrames(oneVideo()).frames;
    expect(d.decodeVideo.mock.calls.map(([, seconds]) => seconds)).toEqual(frames.map((frame) => (60 + frame) / 30));
    expect(made.slice(0, 12).every((canvas) => canvas.calls.some(([name, image]) => name === "drawImage" && image === VIDEO_FRAME))).toBe(true);
  });

  it("the fonts are loaded before any text is drawn, and the times are white on the black strip under each tile, never on the frame", async () => {
    const d = deps();
    const result = await renderPreviewSheet(textOnly(600), d);
    expect(result.kind).toBe("picture");
    expect(d.loadFonts).toHaveBeenCalledTimes(12);
    const sheet = made[12];
    const fonts = sheet.calls.filter(([name]) => name === "set font").map(([, font]) => font);
    expect(fonts).toEqual(['600 14px system-ui, -apple-system, "Segoe UI", sans-serif']);
    const fills = sheet.calls.filter(([name]) => name === "set fillStyle").map(([, fill]) => fill);
    expect(fills).toEqual(["#000", "#fff"]);
    // Nothing is painted over a frame after it is put down: only its time, below it.
    expect(sheet.calls.filter(([name]) => name === "fillRect")).toEqual([["fillRect", 0, 0, 720, 1026]]);
    const texts = sheet.calls.filter(([name]) => name === "fillText");
    texts.forEach(([, , x, y], i) => {
      const top = Math.floor(i / 4) * 342;
      expect([x, y]).toEqual([(i % 4) * 180 + 6, top + 320 + 11]);
    });
  });

  it("a sheet over 250 KB is made again at a lower quality, then with smaller tiles, without drawing the frames again", async () => {
    const big = jpegOf(PREVIEW_SHEET_BYTES + 1);
    const d = deps({}, [big, big, jpegOf(PREVIEW_SHEET_BYTES)]);
    const result = await renderPreviewSheet(textOnly(600), d);
    if (result.kind !== "picture") throw new Error("expected a picture");
    expect(result.jpeg.size).toBe(PREVIEW_SHEET_BYTES);
    expect(made).toHaveLength(15);
    expect(sheetCanvases().map((canvas) => [canvas.width, canvas.height, canvas.encoded[0][1]])).toEqual([[720, 1026, 0.8], [720, 1026, 0.6], [540, 780, 0.6]]);
    const smaller = made[14];
    expect(drawn(smaller)[5].slice(2)).toEqual([135, 260, 135, 240]);
    expect(smaller.calls.filter(([name]) => name === "set font").map(([, font]) => font)).toEqual(['600 12px system-ui, -apple-system, "Segoe UI", sans-serif']);
    expect(result.plan.columns).toBe(4);
  });

  it("a sheet that stays too big at every size is skipped", async () => {
    const d = deps({}, [jpegOf(PREVIEW_SHEET_BYTES + 1)]);
    expect(await renderPreviewSheet(textOnly(600), d)).toEqual({ kind: "skip" });
    expect(sheetCanvases()).toHaveLength(4);
  });

  it("every tile's picture is closed afterwards, whatever happens", async () => {
    await renderPreviewSheet(textOnly(600), deps());
    expect(tiles).toHaveLength(12);
    expect(tiles.every((tile) => tile.image.close.mock.calls.length === 1)).toBe(true);

    await renderPreviewSheet(textOnly(600), deps({}, [null]));
    expect(tiles.every((tile) => tile.image.close.mock.calls.length === 1)).toBe(true);

    // Asked a few times for each tile: stale somewhere in the middle of the twelve.
    let asked = 0;
    expect(await renderPreviewSheet(textOnly(600), deps(), () => ++asked < 20)).toEqual({ kind: "stopped" });
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles.length).toBeLessThan(12);
    expect(tiles.every((tile) => tile.image.close.mock.calls.length === 1)).toBe(true);
  });

  it("waits, reading nothing, while a picture on the sheet is uploading", async () => {
    const d = deps({ library: () => ({ assets: { a: assetView({ status: "uploading" }) }, loaded: true }) });
    expect(await renderPreviewSheet(oneVideo(), d)).toEqual({ kind: "wait" });
    expect(d.makeCanvas).not.toHaveBeenCalled();
    expect(d.readFile).not.toHaveBeenCalled();
  });

  it("a removed file's clip is drawn as its placeholder, labelled as the editor labels it, and the plan says so", async () => {
    const d = deps({ library: () => ({ assets: { a: assetView({ removed: true }) }, loaded: true }) });
    const result = await renderPreviewSheet(oneVideo(), d);
    if (result.kind !== "picture") throw new Error("expected a picture");
    expect(d.readFile).not.toHaveBeenCalled();
    expect(made[0].calls.some(([name, value]) => name === "set fillStyle" && value === PLACEHOLDER_FILL.video)).toBe(true);
    expect(labels(made[0])).toEqual([PLACEHOLDER_LABELS.removed]);
    expect(result.plan.missing).toEqual(result.plan.frames);

    const gone = deps({ library: () => ({ assets: {}, loaded: true }) });
    await renderPreviewSheet(oneVideo(), gone);
    expect(labels(made[0])).toEqual([PLACEHOLDER_LABELS.unknown]);
  });

  it("a frame that cannot be decoded at its moment shows the file's still, and the plan names those frames, and only those", async () => {
    // sampleDoc: c1 plays from frame 0 to 30 and c2 from 30 to 60, both of asset a; c2's frames cannot be decoded here.
    const doc = sampleDoc();
    const d = deps({
      decodeVideo: vi.fn(async (_blob: Blob, _seconds: number, clipId: string) => (clipId === "c2" ? null : { image: VIDEO_FRAME, width: 640, height: 360 })),
    });
    const result = await renderPreviewSheet(doc, d);
    if (result.kind !== "picture") throw new Error(`expected a picture, got ${result.kind}`);
    const underC2 = result.plan.frames.filter((frame) => frame >= 30 && frame < 60);
    expect(underC2.length).toBeGreaterThan(0);
    expect(result.plan.stills).toEqual(underC2);
    expect(result.plan.missing).toBeUndefined();
    expect(d.readFile.mock.calls.filter(([fileId]) => fileId === "post-a")).toHaveLength(underC2.length);
    expect(PreviewSheetPlan.safeParse(result.plan).success).toBe(true);
  });

  it("a file that cannot be read at all shows its still in every tile, and the plan says so of each", async () => {
    const d = deps({ readFile: vi.fn(async (fileId: string) => (fileId === "prev-a" ? null : new Blob([fileId]))) });
    const result = await renderPreviewSheet(oneVideo(), d);
    if (result.kind !== "picture") throw new Error("expected a picture");
    expect(result.plan.stills).toEqual(result.plan.frames);
  });

  it("every picture decoded at its moment: the plan names no stand-ins", async () => {
    const result = await renderPreviewSheet(oneVideo(), deps());
    if (result.kind !== "picture") throw new Error("expected a picture");
    expect(Object.keys(result.plan)).toEqual(["fps", "columns", "frames", "markers"]);
  });

  it("is skipped when a file and its still cannot be read, when a tile cannot be read back, and with no canvas", async () => {
    const unread = deps({ readFile: vi.fn(async () => null) });
    expect(await renderPreviewSheet(oneVideo(), unread)).toEqual({ kind: "skip" });
    expect(sheetCanvases()).toEqual([]);

    const noTile = deps({ decodeImage: vi.fn(async () => null) });
    expect(await renderPreviewSheet(textOnly(600), noTile)).toEqual({ kind: "skip" });
    const thrown = deps({ decodeImage: vi.fn(async () => { throw new Error("no decoder"); }) });
    expect(await renderPreviewSheet(textOnly(600), thrown)).toEqual({ kind: "skip" });

    const noContext = deps({ makeCanvas: vi.fn((): FrameCanvas => ({ getContext: () => null, toBlob: (done) => done(null) })) });
    expect(await renderPreviewSheet(textOnly(600), noContext)).toEqual({ kind: "skip" });
    const noSheet = deps({}, [null]);
    expect(await renderPreviewSheet(textOnly(600), noSheet)).toEqual({ kind: "skip" });
    const empty = deps({}, [jpegOf(0)]);
    expect(await renderPreviewSheet(textOnly(600), empty)).toEqual({ kind: "skip" });
  });

  it("stops at its next step once it is no longer current: before a tile, between tiles, and before the sheet is put together", async () => {
    const never = deps();
    expect(await renderPreviewSheet(textOnly(600), never, () => false)).toEqual({ kind: "stopped" });
    expect(never.makeCanvas).not.toHaveBeenCalled();
    expect(never.loadFonts).not.toHaveBeenCalled();

    // Current for the whole of the twelve tiles, stale when the sheet is about to be put together.
    let current = true;
    const late = deps({
      decodeImage: vi.fn(async () => {
        const tile = { image: { close: vi.fn() }, width: 180, height: 320 };
        tiles.push(tile);
        if (tiles.length === 12) current = false;
        return tile as unknown as { image: CanvasImageSource; width: number; height: number };
      }),
    });
    expect(await renderPreviewSheet(textOnly(600), late, () => current)).toEqual({ kind: "stopped" });
    expect(sheetCanvases()).toEqual([]);
    expect(made).toHaveLength(12);
  });

  it("an empty project is one black tile at 0.00s", async () => {
    const d = deps();
    const result = await renderPreviewSheet(createEmptyDoc("long_16x9"), d);
    expect(result).toMatchObject({ kind: "picture", plan: { fps: 30, columns: 1, frames: [0], markers: [] } });
    expect(made.map((canvas) => [canvas.width, canvas.height])).toEqual([[320, 180], [320, 202]]);
    expect(labels(made[1])).toEqual(["0.00s"]);
  });
});
