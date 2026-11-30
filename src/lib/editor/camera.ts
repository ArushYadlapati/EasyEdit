import { isCamera, takesDepth } from "@/lib/timeline/camera";
import type { TimelineDoc } from "@/lib/timeline";

// The editor's side of cameras: whether a clip has a camera in front of it.

// Whether a camera sits on a track in front of the clip's own, at any time: only then can a camera move it, so only
// then has its Depth anything to do. A clip a camera never moves (captions, an adjustment layer, a camera) has none.
export function cameraInFront(doc: TimelineDoc, clipId: string): boolean {
  const at = doc.tracks.findIndex((track) => track.clips.some((clip) => clip.id === clipId));
  if (at < 0 || !takesDepth(doc.tracks[at].clips.find((clip) => clip.id === clipId)!)) return false;
  return doc.tracks.some((track, i) => i > at && track.clips.some(isCamera));
}
