import type { MediaClip, NestClip, TimelineDoc, Track } from "@/lib/timeline";
import { hasNests, nestTracks } from "@/lib/timeline/nest";
import { crossfadeFrames, crossfadeInto } from "./compositor";

// Where the compositor draws each picture a nest holds. The project's laid-out clips (expandNests) have a nest's clips
// cut to the part the nest plays, but the drawing follows the nest's own timeline: a clip inside that the next one
// blends from (any kind in FROM_BEFORE, a spin and a custom one too) is drawn on under it past its end, even where the
// nest's cut has left that clip out, and a nest that the next clip on its own track blends from is drawn on past its
// end, with whatever its timeline shows there. Whatever finds a frame's media (the preview's, the export's, Save
// frame's) reads these spans as well, so that what is drawn there has its picture.

// clip: the nest's clip under the id the nest draws it by (nestTracks), whole. from, to: the project frames it is drawn
// on, the first and the one after the last. Its moment at a project frame is its own at nestFrame(nest, frame).
// track: the nest's own track.
export type NestSpan = { clip: MediaClip & { type: "video" | "image" }; nest: NestClip; track: Track; from: number; to: number };

const NONE: ReadonlyMap<string, NestSpan> = new Map();
const SPANS = new WeakMap<readonly Track[], ReadonlyMap<string, NestSpan>>();

// Each video and image clip of the project's nests by the id the nest draws it by: the frames it is drawn on. A nest
// on a hidden track, or a clip on a hidden track of the nest, is drawn on none. A project with no nest has none.
export function nestSpans(doc: Pick<TimelineDoc, "tracks">): ReadonlyMap<string, NestSpan> {
  if (!hasNests(doc)) return NONE;
  const kept = SPANS.get(doc.tracks);
  if (kept) return kept;
  const spans = new Map<string, NestSpan>();
  for (const track of doc.tracks) {
    if (track.hidden) continue;
    for (const nest of track.clips) {
      if (nest.type !== "nest") continue;
      const into = crossfadeInto(track, nest);
      const end = nest.start + nest.duration + (into ? crossfadeFrames(track, into) : 0);
      const shift = nest.start - nest.in; // a frame of the nest's own timeline as the project's
      for (const inner of nestTracks(nest)) {
        if (inner.hidden) continue;
        for (const clip of inner.clips) {
          if (clip.type !== "video" && clip.type !== "image") continue;
          const next = crossfadeInto(inner, clip);
          const from = Math.max(nest.start, clip.start + shift);
          const to = Math.min(end, clip.start + clip.duration + (next ? crossfadeFrames(inner, next) : 0) + shift);
          if (to > from) spans.set(clip.id, { clip: clip as NestSpan["clip"], nest, track, from, to });
        }
      }
    }
  }
  SPANS.set(doc.tracks, spans);
  return spans;
}
