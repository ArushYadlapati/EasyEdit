import type { MediaClip } from "@/lib/timeline";
import { sourceFrameAt } from "@/lib/timeline/time-map";

// Which moment of its file a clip shows at a timeline frame, in the file's own seconds: the clip's in point plus the
// frames since its start, times its speed (below 0 the clip runs backward from `in`; at 0 it holds that frame), or,
// for a clip whose speed is keyed, plus the footage under its speed curve so far (time-map.ts). An image has one
// moment. The preview, thumbnails, Save frame and the export all read the clock from here, so each frame of a file is
// the same one wherever it is drawn.
export function sourceSeconds(clip: MediaClip, frame: number, fps: number): number {
  if (clip.type === "image") return 0;
  return sourceFrameAt(clip, frame) / fps;
}
