import { newLightClip, type LightKind, type TimelineDoc } from "@/lib/timeline";
import { addInFrontOps, type FrontPlan } from "./adjustment";

// Lights in the editor: adding one, and what the editor says about each kind.

// How long a new light lasts, where it has the room.
export const LIGHT_SECONDS = 5;

// The kinds kept behind a fold where the lights are listed: the loud ones, which suit few videos.
export const FOLDED_LIGHTS: readonly LightKind[] = ["sparks", "snow"];

// A new light of this kind starting at the frame, in front of every picture: on the front-most video or overlay track
// when that track is free there, else on an overlay track of its own (addInFrontOps). seed: what scatters it; the
// caller picks one. ids: the new clip's id and, if a track is made, the track's.
export function addLightOps(doc: TimelineDoc, frame: number, kind: LightKind, ids: { clip: string; track: string }, seed: number): FrontPlan {
  return addInFrontOps(doc, frame, ids, LIGHT_SECONDS, (duration) => ({ id: ids.clip, ...newLightClip(kind, { start: frame, duration, seed }) }));
}
