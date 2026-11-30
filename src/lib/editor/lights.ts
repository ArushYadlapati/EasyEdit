import { LIGHT_COLORS, hasSource, lightStart, newLightClip, type LightClip, type LightKind, type OpInput, type TimelineDoc } from "@/lib/timeline";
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

// What each kind is, in a line, for the inspector. The two with a source say how it is moved.
export const LIGHT_HINT: Record<LightKind, string> = {
  flare: "A bright source with a streak and soft rings across the frame. Drag its box on the preview to move the source.",
  leak: "Warm patches of light that drift in over one edge. Direction turns the edge they come from.",
  rays: "A fan of soft beams from a source. Drag its box on the preview to move the source. Direction turns the beams.",
  dust: "Small motes catching the light as they drift slowly, a few near enough to blur. Direction turns the way they drift.",
  sparks: "Quick bright streaks thrown up from the lower part of the frame, that rise, fall and die. Position Y moves where they start. Direction turns the way they are thrown.",
  embers: "Slow glows that rise from the lower part of the frame, flicker and sway, and burn out. Position Y moves where they start. Direction turns the way they rise.",
  snow: "Falling flakes, near and far. Direction turns the way they fall.",
  bokeh: "Large soft discs that drift and breathe. Direction turns the way they drift.",
};

// The second colour a light gets when it is given one: its kind's own, or for a kind that starts with one colour, a
// tint that sets some of it apart from the rest.
const SECOND_COLOR: Record<LightKind, string> = {
  flare: LIGHT_COLORS.flare.color2 ?? "#7fb4ff",
  leak: LIGHT_COLORS.leak.color2 ?? "#ffc46b",
  rays: "#ffc98a",
  dust: "#ffd9a8",
  sparks: LIGHT_COLORS.sparks.color2 ?? "#ff5a1f",
  embers: LIGHT_COLORS.embers.color2 ?? "#ffb347",
  snow: "#cfe4ff",
  bokeh: LIGHT_COLORS.bokeh.color2 ?? "#a8d0ff",
};

export function secondColorStart(kind: LightKind): string {
  return SECOND_COLOR[kind];
}

const sameColor = (a: string | null | undefined, b: string | null | undefined) => (a ?? null)?.toLowerCase() === (b ?? null)?.toLowerCase();

// Whether a light still has the colours a new one of its kind starts with.
export function hasOwnColors(clip: Pick<LightClip, "light" | "color" | "color2">): boolean {
  const own = LIGHT_COLORS[clip.light];
  return sameColor(clip.color, own.color) && sameColor(clip.color2, own.color2);
}

// A light made another kind, as one change. What it was given by its old kind follows the new one, so a light left as
// it was added becomes a new light of the other kind: its colours, when they are still the old kind's own, and its
// place, when it is still where the old kind starts. A kind that fills the frame also goes back to the middle when
// the light had a source, since a source is put where the light should come from, not where a field should sit.
// Colours picked by hand stay, and so does a place that is keyframed. [] when it is that kind already.
export function lightKindOps(clip: LightClip, kind: LightKind): OpInput[] {
  if (kind === clip.light) return [];
  const patch: Record<string, unknown> = { light: kind };
  if (hasOwnColors(clip)) {
    const { color, color2 = null } = LIGHT_COLORS[kind];
    if (!sameColor(clip.color, color)) patch.color = color;
    if (!sameColor(clip.color2, color2)) patch.color2 = color2;
  }
  const keyed = (clip.keyframes?.x?.length ?? 0) > 0 || (clip.keyframes?.y?.length ?? 0) > 0;
  const { x, y } = clip.transform;
  const from = lightStart(clip.light);
  const to = lightStart(kind);
  const untouched = x === from.x && y === from.y;
  if (!keyed && (untouched || (hasSource(clip.light) && !hasSource(kind))) && (x !== to.x || y !== to.y)) patch.transform = { x: to.x, y: to.y };
  return [{ op: "update_clip", clipId: clip.id, patch }];
}
