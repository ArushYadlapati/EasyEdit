import { renderFrame, type FrameCanvas, type FrameDeps, type FrameRequest, type FrameSource } from "@/lib/editor/frame-render";
import { mediaWants } from "@/lib/editor/media-plan";
import type { LibraryState } from "@/lib/media/library-store";
import { playbackFileFor, posterFileFor } from "@/lib/media/playback";
import { drawnClips } from "@/lib/render/compositor";
import { thumbnailFrame } from "@/lib/render/thumbnail-frame";
import type { TimelineDoc } from "@/lib/timeline";
import { mayShow } from "@/lib/timeline/keyframes";
import { blendsFrames } from "@/lib/timeline/speed";

export const THUMBNAIL_LONG_SIDE = 640;
export const THUMBNAIL_QUALITY = 0.8;
export const THUMBNAIL_SOURCE_MAX_SIDE = 1280; // a picture is decoded no larger than this on its long side

// The picture's size: the project's shape, THUMBNAIL_LONG_SIDE on its long side, so a smaller project is scaled up.
export function thumbnailSize(doc: { width: number; height: number }): { width: number; height: number } {
  const k = THUMBNAIL_LONG_SIDE / Math.max(doc.width, doc.height);
  return { width: Math.max(1, Math.round(doc.width * k)), height: Math.max(1, Math.round(doc.height * k)) };
}

// One picture the frame needs: its file, and its library still as the fallback.
export type ThumbnailSource = FrameSource;
export type ThumbnailPlan =
  | { kind: "draw"; frame: number; sources: ThumbnailSource[] }
  | { kind: "wait" } // shown media is uploading or having its preview made, or the library has not loaded
  | { kind: "skip" }; // shown media was removed or is missing, or has neither a file nor a still

// What drawing the thumbnail needs, settled before anything is read: each picture that shows under its frame, or why it
// cannot be drawn yet (wait) or at all (skip). Every picture is looked at, so a skip anywhere wins over a wait anywhere.
export function planThumbnail(doc: TimelineDoc, library: Pick<LibraryState, "assets" | "loaded">): ThumbnailPlan {
  const frame = thumbnailFrame(doc);
  const seconds = new Map(mediaWants(doc, frame, { playing: false, rate: 1 }).map((want) => [want.clipId, want.seconds]));
  const sources: ThumbnailSource[] = [];
  let wait = false;
  let skip = false;
  // A crossfade's outgoing clip drawn under the frame is a picture too; mediaWants gives its moment past its out point.
  for (const { clip } of drawnClips(doc, frame)) {
    if (clip.type !== "video" && clip.type !== "image") continue;
    if (!mayShow(clip)) continue; // shows nothing, so it is neither waited for nor a reason to skip
    const asset = library.assets[clip.assetId];
    if (asset === undefined && !library.loaded) {
      wait = true;
      continue;
    }
    const file = playbackFileFor(asset);
    const stillId = posterFileFor(asset);
    if (file.fileId !== null) {
      // A clip whose slow motion is smoothed is drawn from two frames here too, of the file the editor plays.
      sources.push({ clipId: clip.id, kind: clip.type, fileId: file.fileId, seconds: seconds.get(clip.id) ?? 0, stillId, ...(blendsFrames(clip) && { blend: true as const }) });
    } else if (file.why === "uploading" || file.why === "preparing") {
      wait = true;
    } else if (file.why === "no-preview" && stillId !== null) {
      sources.push({ clipId: clip.id, kind: clip.type, fileId: null, seconds: seconds.get(clip.id) ?? 0, stillId });
    } else {
      skip = true;
    }
  }
  if (skip) return { kind: "skip" };
  if (wait) return { kind: "wait" };
  return { kind: "draw", frame, sources };
}

// The detached canvas the picture is drawn on.
export type ThumbnailCanvas = FrameCanvas;

// What drawing the picture needs from the page: the library, its files, the browser's decoders and fonts, and a canvas.
export type ThumbnailDeps = FrameDeps & { library(): Pick<LibraryState, "assets" | "loaded"> };

// stopped: isCurrent() turned false partway; nothing more was read, drawn or encoded.
export type ThumbnailResult = { kind: "picture"; jpeg: Blob } | { kind: "wait" } | { kind: "skip" } | { kind: "stopped" };

// Draws the frame planThumbnail names off-screen with renderFrame, and encodes it as a small JPEG. A frame that could
// not be drawn (no canvas, a file and its still that could not be read or decoded) is skipped.
export async function renderThumbnail(doc: TimelineDoc, deps: ThumbnailDeps, isCurrent: () => boolean = () => true): Promise<ThumbnailResult> {
  const plan = planThumbnail(doc, deps.library());
  if (plan.kind !== "draw") return { kind: plan.kind };
  const request: FrameRequest = { frame: plan.frame, size: thumbnailSize(doc), sources: plan.sources, type: "image/jpeg", quality: THUMBNAIL_QUALITY };
  const result = await renderFrame(doc, request, deps, isCurrent);
  if (result.kind === "picture") return { kind: "picture", jpeg: result.blob };
  if (result.kind === "failed") return { kind: "skip" };
  return { kind: "stopped" };
}
