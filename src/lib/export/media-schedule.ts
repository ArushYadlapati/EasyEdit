import { crossfadeFrames, crossfadeInto } from "@/lib/render/compositor";
import { nestSpans } from "@/lib/render/nest-spans";
import { sourceSeconds } from "@/lib/render/source-time";
import type { MediaClip, TimelineDoc } from "@/lib/timeline";
import { mayShow } from "@/lib/timeline/keyframes";
import { expandNests, nestFrame } from "@/lib/timeline/nest";
import { blendsFrames } from "@/lib/timeline/speed";

// Which moment of which file each drawn clip of an export needs at each frame, and the last frame each file is used,
// so the worker knows when to open a decoder and when it may let go of it.

export type ClipMedia = { fileId: string } | { label: string }; // the file a clip draws from, or its placeholder's text

export type ScheduledClip = {
  clipId: string;
  kind: "video" | "image";
  fileId: string;
  start: number; // the first timeline frame it draws
  end: number; // the frame after its last
  seconds: number[]; // a video's moment for each frame start … end − 1; empty for an image
  // A video whose slow motion is smoothed: its reader hands over, for each moment, the frame shown then and the one
  // after it, with the mix between them. Left out for every other clip.
  blend?: true;
};

export type MediaSchedule = { clips: ScheduledClip[]; lastUse: Record<string, number> }; // lastUse: fileId → the last frame any clip of it draws

// Every video or image clip that draws a picture from a file, in the compositor's drawing order: tracks in order, each
// track's clips in order. A clip on a hidden track, invisible for its whole length, shown as a placeholder or with no
// entry draws none. A clip the next one crossfades in from draws on under it for the crossfade's length, its moments
// running on past its out point. A clip whose slow motion is smoothed has the same moments, and is marked. A nest's
// clip draws for as long as the nest draws it (nestSpans): past the nest's cut, as an outgoing clip under a blend at
// the nest's edge or inside it, and even where the cut leaves the clip out, after the rest.
export function mediaSchedule(doc: TimelineDoc, clips: Record<string, ClipMedia>): MediaSchedule {
  const scheduled: ScheduledClip[] = [];
  const lastUse: Record<string, number> = {};
  // at: a project frame as a frame of the clip's own timeline.
  const add = (clip: MediaClip, kind: ScheduledClip["kind"], fileId: string, start: number, end: number, at: (frame: number) => number) => {
    const seconds = kind === "video" ? Array.from({ length: end - start }, (_, i) => sourceSeconds(clip, at(start + i), doc.fps)) : [];
    scheduled.push({ clipId: clip.id, kind, fileId, start, end, seconds, ...(blendsFrames(clip) && { blend: true as const }) });
    lastUse[fileId] = Math.max(lastUse[fileId] ?? -1, end - 1);
  };
  const spans = nestSpans(doc);
  const laidOut = new Set<string>();
  for (const track of expandNests(doc).tracks) {
    if (track.hidden) continue;
    for (const clip of track.clips) {
      if (clip.type !== "video" && clip.type !== "image") continue;
      laidOut.add(clip.id);
      if (!mayShow(clip)) continue;
      const media = clips[clip.id];
      if (!media || !("fileId" in media)) continue;
      const into = crossfadeInto(track, clip);
      const end = clip.start + clip.duration + (into ? crossfadeFrames(track, into) : 0);
      add(clip, clip.type, media.fileId, clip.start, Math.max(end, spans.get(clip.id)?.to ?? end), (frame) => frame);
    }
  }
  for (const { clip, nest, from, to } of spans.values()) {
    if (laidOut.has(clip.id) || !mayShow(clip)) continue;
    const media = clips[clip.id];
    if (!media || !("fileId" in media)) continue;
    add(clip, clip.type, media.fileId, from, to, (frame) => nestFrame(nest, frame));
  }
  return { clips: scheduled, lastUse };
}

// The text of a clip's placeholder in the export: its own label when it has one, else the compositor's default.
export function exportPlaceholderLabel(clips: Record<string, ClipMedia>): (clip: MediaClip) => string {
  return (clip) => {
    const media = clips[clip.id];
    if (media && "label" in media) return media.label;
    return clip.type === "video" ? "Video" : "Image";
  };
}
