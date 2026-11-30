import { Mask, effectiveTransform, maskAt, movedAlike, type AdjustmentClip, type Clip, type MediaClip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { NO_CROP } from "@/lib/timeline/presets";
import { FOLLOW_MAX_SECONDS, filePlace, followOps, frameToPicture, pictureToFrame, shownPlace } from "./follow";

// A mask that follows: its middle is kept on what is under it in a video, frame by frame, and the clip gets maskX and
// maskY keyframes that say where the middle is. It works for a video's own mask, and for an adjustment layer's mask
// over the video under it. This file works out which video and which place of its file, turns a place found back
// into where the mask's middle goes, and makes the edit. Pure; follow-job.ts reads the video.

type Video = MediaClip & { type: "video" };
export type MaskFollowRefusal = "not-maskable" | "no-mask" | "not-here" | "locked" | "backward" | "no-video" | "turned" | "too-long" | "off-picture" | "camera";
// masked: the clip whose mask follows. own: the mask is the video's own; else it is an adjustment layer's, over the
// video. file: the place of the video's file under the mask's middle at the playhead, 0 to 1 each way. from, to: the
// frames of the project followed through, the end not included.
export type MaskFollowPlan =
  | { ok: true; masked: Video | AdjustmentClip; video: Video; own: boolean; from: number; to: number; at: number; file: { u: number; v: number } }
  | { ok: false; why: MaskFollowRefusal };

// Which clips have a mask that can follow something: a video (its own picture moves) and an adjustment layer (the
// pictures under it do). An image, and a nest, hold still or hold many things.
export function followsMask(clip: Clip): clip is Video | AdjustmentClip {
  return clip.type === "video" || clip.type === "adjustment";
}

const keyed = (clip: Clip, props: readonly string[]) => props.some((prop) => ((clip.keyframes as Record<string, unknown[]> | undefined)?.[prop]?.length ?? 0) > 0);
const inside = (p: { u: number; v: number }) => p.u >= 0 && p.u <= 1 && p.v >= 0 && p.v <= 1;

// What making `clipId`'s mask follow at the playhead comes to. A video's own mask is placed in shares of the part of
// its picture that shows, so its middle is a place of its file whatever the clip's place, turn or flip. An adjustment
// layer's mask is placed in shares of the frame: the video is the nearest one under its track that plays forward at
// the playhead with the mask's middle inside its picture, and, as for Follow, one that is turned, flipped or moving
// by keyframes is not followed on, nor one a camera moves while the mask is on (camera.ts movedAlike): a camera never
// moves an adjustment layer, so its mask would not stay on what moves under it. A video's own mask moves with its
// picture, camera and all. sourceOf: the picture size of a video's file.
export function maskFollowPlan(doc: TimelineDoc, clipId: string, playhead: number, sourceOf: (clip: Video) => { width: number; height: number } | null): MaskFollowPlan {
  const home = doc.tracks.findIndex((track) => track.clips.some((clip) => clip.id === clipId));
  const masked = home < 0 ? undefined : doc.tracks[home].clips.find((clip) => clip.id === clipId);
  if (!masked || !followsMask(masked)) return { ok: false, why: "not-maskable" };
  if (!masked.mask) return { ok: false, why: "no-mask" };
  if (playhead < masked.start || playhead >= masked.start + masked.duration) return { ok: false, why: "not-here" };
  if (doc.tracks[home].locked) return { ok: false, why: "locked" };
  const middle = maskAt(masked, playhead)!;
  const plan = (video: Video, own: boolean, file: { u: number; v: number }): MaskFollowPlan => {
    const from = Math.max(masked.start, video.start);
    const to = Math.min(masked.start + masked.duration, video.start + video.duration);
    if (to - from > FOLLOW_MAX_SECONDS * doc.fps) return { ok: false, why: "too-long" };
    if (!own && !movedAlike(doc, masked, video, from, to)) return { ok: false, why: "camera" };
    return { ok: true, masked, video, own, from, to, at: playhead, file };
  };
  if (masked.type === "video") {
    const video = masked as Video;
    if (video.speed <= 0) return { ok: false, why: "backward" };
    // The part of the file that shows is the part the crop leaves, at this frame.
    const crop = effectiveTransform(video, playhead).crop ?? NO_CROP;
    const file = { u: crop.left + middle.x * (1 - crop.left - crop.right), v: crop.top + middle.y * (1 - crop.top - crop.bottom) };
    return inside(file) ? plan(video, true, file) : { ok: false, why: "off-picture" };
  }
  // An adjustment layer changes the tracks before its own, so its video is one of those, the nearest first.
  for (const track of doc.tracks.slice(0, home).reverse()) {
    if (track.hidden) continue;
    for (const clip of track.clips) {
      if (clip.type !== "video" || clip.speed <= 0 || playhead < clip.start || playhead >= clip.start + clip.duration) continue;
      const video = clip as Video;
      const shown = frameToPicture(doc, video, sourceOf(video), middle.x, middle.y);
      if (!inside(shown)) continue;
      if (video.transform.rotation !== 0 || video.transform.flipH || video.transform.flipV || keyed(video, ["x", "y", "scale", "rotation"])) return { ok: false, why: "turned" };
      return plan(video, false, filePlace(video, playhead, doc.fps, shown.u, shown.v));
    }
  }
  return { ok: false, why: "no-video" };
}

// Where the mask's middle goes at a frame of the project, for the place of the video's file found there (0 to 1 each
// way). A video's own: that place as a share of the part of the picture its crop leaves at that frame. An adjustment
// layer's: where the place is drawn on the frame, a stabilized video's picture moved and enlarged as it is drawn.
export function maskPlace(doc: TimelineDoc, plan: Extract<MaskFollowPlan, { ok: true }>, source: { width: number; height: number } | null, frame: number, file: { u: number; v: number }): { x: number; y: number } {
  const { video } = plan;
  if (plan.own) {
    const crop = effectiveTransform(video, frame).crop ?? NO_CROP;
    return { x: (file.u - crop.left) / (1 - crop.left - crop.right), y: (file.v - crop.top) / (1 - crop.top - crop.bottom) };
  }
  const drawn = shownPlace(video, frame, doc.fps, file.u, file.v);
  return pictureToFrame(doc, video, source, drawn.u, drawn.v);
}

// The edit that makes a mask follow: maskX and maskY keyframes through the places found (where its middle is, in the
// mask's own shares, at frames of the project), as few as keep the path, in place of any it had, each within what a
// mask's middle may be. The path is evened out as Follow's is. [] with fewer than two frames to go by.
export function maskFollowOps(masked: Pick<Clip, "id" | "start" | "duration">, found: readonly { frame: number; x: number; y: number }[]): OpInput[] {
  const [first] = followOps(masked, found);
  if (!first || first.op !== "update_clip") return [];
  const { x, y } = (first.patch as { keyframes: Record<"x" | "y", { at: number; value: number }[]> }).keyframes;
  // A middle may be off the picture by as much as a mask's may (the same for x and y).
  const [least, most] = [Mask.shape.x.minValue ?? -1, Mask.shape.x.maxValue ?? 2];
  const held = (list: { at: number; value: number }[]) => list.map((k) => ({ at: k.at, value: Math.min(most, Math.max(least, k.value)) }));
  return [{ op: "update_clip", clipId: masked.id, patch: { keyframes: { maskX: held(x), maskY: held(y) } } }];
}
