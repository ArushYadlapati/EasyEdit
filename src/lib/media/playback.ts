import { LIMITS } from "@/lib/limits";
import { copyDropsFrames } from "./preview-spec";
import { isLocalFile, type AssetView } from "./types";

// The file a clip plays in the editor, or why it has none to play.
export type PlaybackFile =
  | { fileId: string; from: "preview" | "original" }
  | { fileId: null; why: "uploading" | "preparing" | "no-preview" | "removed" | "unknown" };

export function playbackFileFor(asset: AssetView | undefined): PlaybackFile {
  if (!asset) return { fileId: null, why: "unknown" };
  if (asset.removed) return { fileId: null, why: "removed" };
  if (asset.status !== "ready" || asset.originalFileId === null) return { fileId: null, why: "uploading" };
  const original: PlaybackFile = { fileId: asset.originalFileId, from: "original" };
  if (asset.kind !== "video") return original;
  if (asset.previewStatus === "ready" && asset.previewFileId !== null) return { fileId: asset.previewFileId, from: "preview" };
  // A file kept on this computer costs nothing to read, so it plays as it is while its preview copy is made, and
  // when none could be.
  if (isLocalFile(asset.originalFileId)) return original;
  if (asset.previewStatus === "pending") return { fileId: null, why: "preparing" };
  // No preview copy was made. A small original plays well enough as it is.
  return asset.sizeBytes <= LIMITS.mediaDirectPlayBytes ? original : { fileId: null, why: "no-preview" };
}

// Whether the editor plays a preview copy of this video that has fewer frames a second than its original
// (preview-spec.ts). Slow motion of such footage has more to draw from in the original than in what the editor plays.
export function copyHasFewerFrames(asset: AssetView | undefined): boolean {
  if (!asset) return false;
  const file = playbackFileFor(asset);
  return file.fileId !== null && file.from === "preview" && copyDropsFrames(asset.fps);
}

// The still picture a clip on the timeline shows: null for audio, an unknown asset, a removed one (its file is in the
// trash, so it is not read) or one whose still is not made yet.
export function posterFileFor(asset: AssetView | undefined): string | null {
  if (!asset || asset.removed || asset.kind === "audio") return null;
  return asset.posterFileId;
}

// What a clip shows in place of its picture. loading and failed are about reading the file, not about the asset.
export const PLACEHOLDER_LABELS: Record<"uploading" | "preparing" | "no-preview" | "removed" | "unknown" | "loading" | "failed", string> = {
  uploading: "Uploading",
  preparing: "Preparing preview",
  "no-preview": "No preview",
  removed: "Media removed",
  unknown: "Media not found",
  loading: "Loading",
  failed: "Can't load media",
};
