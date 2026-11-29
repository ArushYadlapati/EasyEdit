import { builtInFact, builtInSound, type SoundId } from "@/lib/audio/sfx-catalogue";
import type { OpInput, TimelineDoc } from "@/lib/timeline";
import { mediaClipFor, mediaLengthFrames } from "./media-clips";
import { placeClips } from "./placement";
import { findClip } from "./store";

// Pure builders for putting a built-in sound where it belongs against the picture. Each returns ops and never
// touches the store.

// The sounds a clip's menu puts on the cut where the clip starts, and what the menu calls each. The kit has more of
// every kind in the Built-in tab; these are the ones that suit most cuts.
export const CUT_SOUNDS = [
  { kind: "impact", label: "Add impact here", sound: "sfx:impact-hard" },
  { kind: "whoosh", label: "Add whoosh here", sound: "sfx:whoosh-short" },
  { kind: "riser", label: "Add riser here", sound: "sfx:riser-short" },
] as const satisfies readonly { kind: string; label: string; sound: SoundId }[];
export type CutSound = (typeof CUT_SOUNDS)[number]["kind"];

// The least of the way to its hit a sound must have room for, or it is not put there: a riser with no rise, or a
// whoosh that has already gone by, is not what was asked for.
const LEAST_LEAD = 1 / 3;

export type CutSoundPlan = { ok: true; ops: OpInput[]; clipIds: string[] } | { ok: false; why: "nothing" | "early" | "room" };

// Puts a built-in sound on the cut where a clip starts, by the sound's anchor: an impact's hit falls on the clip's
// first frame, a whoosh passes on the cut, a riser reaches its top on it. The sound starts its anchor's whole frames
// before the cut; where the project starts sooner than that, the sound loses its beginning and keeps its place. It goes on an
// audio track with room (a new one when none has) and is not linked to the clip. Not ok for a clip that is not
// there or is itself sound ("nothing"), when too little of the way to the hit would fit before the cut ("early"), or
// when no track has room and the project can hold no more ("room").
export function cutSoundOps(doc: TimelineDoc, clipId: string, kind: CutSound, genId: () => string): CutSoundPlan {
  const clip = findClip(doc, clipId)?.clip;
  if (!clip || clip.type === "audio" || clip.type === "caption" || (clip.type === "placeholder" && clip.accepts === "audio")) return { ok: false, why: "nothing" };
  const sound = builtInSound(CUT_SOUNDS.find((s) => s.kind === kind)!.sound)!;
  const fact = builtInFact(sound.id)!;
  const cut = clip.start;
  // The whole frames from the sound's start to its hit, counted down: the hit falls within the cut's own frame, and
  // is never heard before the cut.
  const lead = Math.floor(sound.anchor * doc.fps);
  if (lead > 0 && cut < lead * LEAST_LEAD) return { ok: false, why: "early" };
  const lost = Math.max(0, lead - cut); // the frames of its beginning that would fall before the project's start
  const length = mediaLengthFrames(fact, doc.fps)!;
  if (lost >= length) return { ok: false, why: "early" };
  const made = mediaClipFor(fact, cut - (lead - lost), doc.fps, { inSeconds: lost / doc.fps });
  if (!made) return { ok: false, why: "early" };
  const placement = placeClips(doc, [{ clip: { ...made, id: "new" }, trackId: null }], genId);
  return placement.ok ? placement : { ok: false, why: "room" };
}
