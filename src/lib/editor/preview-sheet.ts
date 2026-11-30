import { renderFrame, type FrameCanvas, type FrameDeps, type FrameSource } from "@/lib/editor/frame-render";
import { mediaWants } from "@/lib/editor/media-plan";
import type { LibraryState } from "@/lib/media/library-store";
import { PLACEHOLDER_LABELS, playbackFileFor, posterFileFor } from "@/lib/media/playback";
import { PREVIEW_SHEET_BYTES, PREVIEW_SHEET_COLUMNS, PREVIEW_SHEET_FRAMES, type PreviewSheetPlan } from "@/lib/projects/preview-sheet-plan";
import type { Ctx2D, ResolvedSource } from "@/lib/render/compositor";
import { thumbnailFrame } from "@/lib/render/thumbnail-frame";
import { docDuration, framesToSeconds, type Clip, type MediaClip, type TimelineDoc } from "@/lib/timeline";
import { mayShow } from "@/lib/timeline/keyframes";
import { expandNests } from "@/lib/timeline/nest";

// A project's contact sheet: up to twelve small frames from through the project on one picture, each with its time
// printed under it, drawn off-screen by an open editor so an AI agent can look at what the project looks like. Every
// tile is a whole frame drawn by renderFrame, the way the dashboard picture and Save frame are drawn.

export const PREVIEW_SHEET_TILE = 320; // a tile's longer side, in pixels, before the sheet has to shrink to fit
// How a sheet that comes out too big is made again, in turn: a lower quality, then smaller tiles.
export const PREVIEW_SHEET_TRIES: readonly { tile: number; quality: number }[] = [
  { tile: PREVIEW_SHEET_TILE, quality: 0.8 },
  { tile: PREVIEW_SHEET_TILE, quality: 0.6 },
  { tile: 240, quality: 0.6 },
  { tile: 180, quality: 0.6 },
];

// The frames a project's sheet shows, earliest first, and which of them are at a marker. They start as the middles of
// twelve equal parts of the project. Then each frame that must be seen takes the place of the one nearest to it that
// is still free: a frame at each marker inside the project, so an agent can ask for a moment by putting a marker
// there, and the dashboard picture's frame. Markers come first: with as many markers as tiles, or more, the sheet is
// all markers, the ones added last, and the dashboard picture's frame is left out. A project shorter than twelve
// frames shows each of its frames once, and an empty one its first frame.
export function previewSheetFrames(doc: TimelineDoc): { frames: number[]; markers: number[] } {
  const length = docDuration(doc);
  const atMarker = new Set((doc.markers ?? []).map((marker) => marker.at).filter((at) => at < length));
  // What must be seen: the markers' frames, the last added first, then the dashboard picture's frame while a tile is
  // left for it.
  const wanted = new Set<number>();
  for (const marker of [...(doc.markers ?? [])].reverse()) {
    if (wanted.size < PREVIEW_SHEET_FRAMES && atMarker.has(marker.at)) wanted.add(marker.at);
  }
  if (wanted.size < PREVIEW_SHEET_FRAMES) wanted.add(thumbnailFrame(doc));
  const spread = new Set<number>();
  for (let i = 0; i < PREVIEW_SHEET_FRAMES && length > 0; i++) spread.add(Math.floor(((i + 0.5) * length) / PREVIEW_SHEET_FRAMES));
  const slots = [...spread].map((frame) => ({ frame, free: true }));
  for (const frame of [...wanted].sort((a, b) => a - b)) {
    let nearest: (typeof slots)[number] | null = null;
    for (const slot of slots) {
      if (slot.free && (nearest === null || Math.abs(slot.frame - frame) < Math.abs(nearest.frame - frame))) nearest = slot;
    }
    if (nearest) Object.assign(nearest, { frame, free: false });
    else slots.push({ frame, free: false });
  }
  const frames = [...new Set(slots.map((slot) => slot.frame))].sort((a, b) => a - b);
  return { frames, markers: frames.filter((frame) => atMarker.has(frame)) };
}

// The size of a tile's time, in pixels: smaller on a smaller tile, never too small to read.
const labelPx = (tile: number) => (tile >= 300 ? 14 : tile >= 220 ? 12 : 11);

// How the sheet is laid out: columns and rows of tiles, each tile's size in pixels (its long side is tile, its short
// side keeps the project's shape), the height of the strip under each tile that holds its time, and the whole
// sheet's size.
export type SheetLayout = { columns: number; rows: number; tileW: number; tileH: number; labelH: number; width: number; height: number };

// Four frames to a row for a tall project and three for a wide or square one, fewer when there are fewer frames, and
// as many rows as that needs. Each tile's time sits in a strip of its own under it, so it never hides a corner of the
// frame (where a logo or a title often is), and it shows even on a project too thin for a label to fit on.
export function sheetLayout(count: number, doc: { width: number; height: number }, tile: number): SheetLayout {
  const portrait = doc.height > doc.width;
  const columns = Math.min(portrait ? PREVIEW_SHEET_COLUMNS : PREVIEW_SHEET_COLUMNS - 1, Math.max(1, count));
  const rows = Math.ceil(Math.max(1, count) / columns);
  const short = Math.max(1, Math.round((tile * Math.min(doc.width, doc.height)) / Math.max(doc.width, doc.height)));
  const tileW = portrait ? short : tile;
  const tileH = portrait ? tile : short;
  const labelH = labelPx(tile) + 8;
  return { columns, rows, tileW, tileH, labelH, width: columns * tileW, height: rows * (tileH + labelH) };
}

// One tile: its frame, each picture that shows under it, and whether a clip under it is drawn as its labelled block.
export type SheetTile = { frame: number; sources: FrameSource[]; missing: boolean };
export type PreviewSheetPlanned =
  | { kind: "draw"; plan: PreviewSheetPlan; tiles: SheetTile[] }
  | { kind: "wait" }; // media on the sheet is uploading or having its preview made, or the library has not loaded

// The pictures one frame needs, as the preview finds them (a nest's clips where the nest plays them, a crossfade's
// outgoing clip past its out point), whether one of them is not ready yet, and whether a clip is drawn as its block. A
// file that was removed, is missing or has neither a preview nor a still is no source at all: its clip draws its
// placeholder, as it does in the editor, so one lost file never hides the rest of the project.
function frameSources(
  doc: TimelineDoc,
  frame: number,
  clips: Map<string, Clip>,
  library: Pick<LibraryState, "assets" | "loaded">,
): { sources: FrameSource[]; wait: boolean; missing: boolean } {
  const sources: FrameSource[] = [];
  let wait = false;
  let missing = false;
  for (const want of mediaWants(doc, frame, { playing: false, rate: 1 })) {
    if (want.type === "audio") continue;
    const clip = clips.get(want.clipId);
    if (clip && !mayShow(clip)) continue; // shows nothing, so it is neither read nor waited for
    const asset = library.assets[want.assetId];
    if (asset === undefined && !library.loaded) {
      wait = true;
      continue;
    }
    const file = playbackFileFor(asset);
    const stillId = posterFileFor(asset);
    // A clip whose slow motion is smoothed is drawn from two frames of its file, as the dashboard picture draws it.
    if (file.fileId !== null) sources.push({ clipId: want.clipId, kind: want.type, fileId: file.fileId, seconds: want.seconds, stillId, ...(want.blend && { blend: true as const }) });
    else if (file.why === "uploading" || file.why === "preparing") wait = true;
    else if (file.why === "no-preview" && stillId !== null) sources.push({ clipId: want.clipId, kind: want.type, fileId: null, seconds: want.seconds, stillId });
    else missing = true;
  }
  return { sources, wait, missing };
}

// The plan with the frames that hold a stand-in, each list only when it has any, so a plain sheet's plan is as before.
function withStandIns(plan: PreviewSheetPlan, stills: Iterable<number>, missing: Iterable<number>): PreviewSheetPlan {
  const sorted = (frames: Iterable<number>) => [...new Set(frames)].sort((a, b) => a - b);
  const [s, m] = [sorted(stills), sorted(missing)];
  return { ...plan, ...(s.length > 0 ? { stills: s } : {}), ...(m.length > 0 ? { missing: m } : {}) };
}

// What a clip drawn as its block says on the sheet: why its picture is not shown, in the editor's own words.
function placeholderLabel(library: Pick<LibraryState, "assets" | "loaded">): (clip: MediaClip) => string {
  return (clip) => {
    const file = playbackFileFor(library.assets[clip.assetId]);
    return file.fileId === null ? PLACEHOLDER_LABELS[file.why] : PLACEHOLDER_LABELS.failed;
  };
}

// What drawing the sheet needs, settled before anything is read: its frames, how they are laid out, and each tile's
// pictures; or that it has to wait. The plan already names the frames where a file with no playable copy shows its
// library still, and where a clip is drawn as its block.
export function planPreviewSheet(doc: TimelineDoc, library: Pick<LibraryState, "assets" | "loaded">): PreviewSheetPlanned {
  const { frames, markers } = previewSheetFrames(doc);
  const clips = new Map(expandNests(doc).tracks.flatMap((track) => track.clips.map((clip) => [clip.id, clip] as const)));
  const tiles: SheetTile[] = [];
  for (const frame of frames) {
    const { sources, wait, missing } = frameSources(doc, frame, clips, library);
    if (wait) return { kind: "wait" };
    tiles.push({ frame, sources, missing });
  }
  const { columns } = sheetLayout(frames.length, doc, PREVIEW_SHEET_TILE);
  const stills = tiles.filter((tile) => tile.sources.some((source) => source.fileId === null)).map((tile) => tile.frame);
  const missing = tiles.filter((tile) => tile.missing).map((tile) => tile.frame);
  return { kind: "draw", plan: withStandIns({ fps: doc.fps, columns, frames, markers }, stills, missing), tiles };
}

// What drawing the sheet needs from the page: the library, its files, the browser's decoders and fonts, and canvases
// that are never added to the page. decodeImage also reads each drawn tile back as a picture.
export type PreviewSheetDeps = FrameDeps & { library(): Pick<LibraryState, "assets" | "loaded"> };

// A drawn sheet: its JPEG and the plan of what it shows.
export type PreviewSheet = { jpeg: Blob; plan: PreviewSheetPlan };
// wait: as planPreviewSheet. skip: it could not be drawn (no canvas, a file and its still that could not be read or
// decoded, or nothing small enough came out). stopped: isCurrent() turned false partway; nothing more was read, drawn
// or encoded.
export type PreviewSheetResult = ({ kind: "picture" } & PreviewSheet) | { kind: "wait" } | { kind: "skip" } | { kind: "stopped" };

function closeImage(value: ResolvedSource): void {
  const image = value.image as { close?: unknown };
  if (typeof image.close !== "function") return;
  try {
    image.close();
  } catch {
    // already closed
  }
}

// The tiles on one canvas in reading order, each with its time in white on the black strip under it, as a JPEG. null
// when there is no canvas to draw on or nothing came out of it.
async function drawSheet(deps: PreviewSheetDeps, pictures: ResolvedSource[], plan: PreviewSheetPlan, doc: TimelineDoc, tile: number, quality: number): Promise<Blob | null> {
  const layout = sheetLayout(pictures.length, doc, tile);
  let canvas: FrameCanvas;
  let ctx: Ctx2D | null;
  try {
    canvas = deps.makeCanvas(layout.width, layout.height);
    ctx = canvas.getContext("2d");
  } catch {
    return null;
  }
  if (!ctx) return null;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.font = `600 ${labelPx(tile)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#fff";
  pictures.forEach((picture, i) => {
    const x = (i % layout.columns) * layout.tileW;
    const y = Math.floor(i / layout.columns) * (layout.tileH + layout.labelH);
    ctx.drawImage(picture.image, x, y, layout.tileW, layout.tileH);
    ctx.fillText(`${framesToSeconds(plan.frames[i], plan.fps)}s`, x + 6, y + layout.tileH + layout.labelH / 2);
  });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  return blob && blob.size > 0 ? blob : null;
}

// Draws the sheet planPreviewSheet names. Each frame is drawn off-screen by renderFrame at a tile's size and read
// back as a picture, one after another, so the page can do other things in between; then they are put together and
// encoded as a JPEG of at most PREVIEW_SHEET_BYTES, smaller or rougher if it has to be. isCurrent is asked before
// each tile, at every step inside it, and before the sheet is put together, so a sheet that has gone stale stops at
// its next step. Every tile's picture is closed on every path. A clip drawn as its block says why, as in the editor,
// and the plan names every frame that shows a stand-in, so the agent is never told a still is the moment.
export async function renderPreviewSheet(doc: TimelineDoc, deps: PreviewSheetDeps, isCurrent: () => boolean = () => true): Promise<PreviewSheetResult> {
  const library = deps.library();
  const planned = planPreviewSheet(doc, library);
  if (planned.kind === "wait") return { kind: "wait" };
  const { tiles } = planned;
  const { tileW, tileH } = sheetLayout(tiles.length, doc, PREVIEW_SHEET_TILE);
  const label = placeholderLabel(library);
  const stills = new Set(planned.plan.stills);
  const pictures: ResolvedSource[] = [];
  try {
    for (const tile of tiles) {
      if (!isCurrent()) return { kind: "stopped" };
      // renderFrame reads a file's library still only when the file could not be read or decoded at its moment, so
      // a still read while this tile is drawn means the tile shows that still in the moment's place.
      const own = new Set(tile.sources.map((source) => source.fileId));
      const fallbacks = new Set(tile.sources.flatMap((source) => (source.fileId !== null && source.stillId !== null && !own.has(source.stillId) ? [source.stillId] : [])));
      const watched: FrameDeps = {
        ...deps,
        readFile: (fileId) => {
          if (fallbacks.has(fileId)) stills.add(tile.frame);
          return deps.readFile(fileId);
        },
      };
      // A PNG, so the tile loses nothing before the one JPEG encode of the whole sheet.
      const request = { frame: tile.frame, size: { width: tileW, height: tileH }, sources: tile.sources, placeholderLabel: label, type: "image/png" as const };
      const drawn = await renderFrame(doc, request, watched, isCurrent);
      if (drawn.kind === "stopped") return { kind: "stopped" };
      if (drawn.kind === "failed") return { kind: "skip" };
      if (!isCurrent()) return { kind: "stopped" };
      const picture = await deps.decodeImage(drawn.blob).catch(() => null);
      if (!picture) return { kind: "skip" };
      pictures.push(picture);
    }
    const plan = withStandIns(planned.plan, stills, planned.plan.missing ?? []);
    for (const { tile, quality } of PREVIEW_SHEET_TRIES) {
      if (!isCurrent()) return { kind: "stopped" };
      const jpeg = await drawSheet(deps, pictures, plan, doc, tile, quality);
      if (!jpeg) return { kind: "skip" };
      if (jpeg.size <= PREVIEW_SHEET_BYTES) return { kind: "picture", jpeg, plan };
    }
    return { kind: "skip" };
  } finally {
    for (const picture of pictures) closeImage(picture);
  }
}
