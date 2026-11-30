import type { PreviewSheetDeps } from "@/lib/editor/preview-sheet";
import { decodeImage, decodeVideoFrame } from "./media/frame-decode";
import type { MediaServices } from "./media/media-context";
import { browserThumbnailDeps } from "./thumbnail-deps";

// A tile is 320 pixels on its long side, so a picture is decoded no larger than twice that: enough for a clip shown
// at twice its size, and a quarter of the work of the dashboard picture's 1280.
export const PREVIEW_SHEET_SOURCE_MAX_SIDE = 640;

// What drawing a contact sheet needs from this page: all that a thumbnail needs, with every picture decoded smaller.
// A decode that throws answers null, so the still is drawn instead. A clip whose slow motion is smoothed is decoded as
// two frames, and a plain clip's decoder is called as it always was.
export function browserPreviewSheetDeps(media: MediaServices): PreviewSheetDeps {
  return {
    ...browserThumbnailDeps(media),
    decodeVideo: (blob, seconds, _clipId, blend) =>
      (blend ? decodeVideoFrame(blob, seconds, PREVIEW_SHEET_SOURCE_MAX_SIDE, true) : decodeVideoFrame(blob, seconds, PREVIEW_SHEET_SOURCE_MAX_SIDE)).catch(() => null),
    decodeImage: (blob) => decodeImage(blob, PREVIEW_SHEET_SOURCE_MAX_SIDE).catch(() => null),
  };
}
