import { clipLook } from "@/lib/render/effects";
import { DEFAULT_TRANSFORM, TransitionKind, type Clip, type Ease } from "@/lib/timeline";

// How each transition travels when it is given no ease, read off the drawing itself, so that what agents are told
// ("left out, slide, spin and custom slow into rest…") is held to what the picture does.

const DOC = { width: 1080, height: 1920, fps: 30 };
const FRAMES = 10;
const NAMED: readonly Ease[] = ["linear", "ease_in", "ease_out", "ease_in_out"];

// What a way in or out shows on one frame. A whip's smear is left out: it is measured differently once an ease is
// named, while the move it smears along is the same.
const shown = (clip: Clip, frame: number) => {
  const { transform, alpha, dip, blur, wipe } = clipLook(clip, frame, DOC);
  return JSON.stringify({ transform, alpha, dip, blur, wipe });
};

// Every frame of a 10-frame way in (or out) of a video, with the ease given or none.
function travel(kind: TransitionKind, isIn: boolean, ease?: Ease): string[] {
  const transition = { kind, frames: FRAMES, ...(kind === "custom" && { from: { x: 0.3, scale: 1.5, rotation: 40, opacity: 0, blur: 20 } }), ...(ease && { ease }) };
  const clip = {
    id: "c",
    type: "video",
    assetId: "a",
    start: 0,
    duration: 4 * FRAMES,
    in: 0,
    speed: 1,
    volume: 1,
    transform: { ...DEFAULT_TRANSFORM },
    ...(isIn ? { transitionIn: transition } : { transitionOut: transition }),
  } as Clip;
  const from = isIn ? 0 : clip.duration - FRAMES;
  return Array.from({ length: FRAMES }, (_, i) => shown(clip, from + i));
}

// The named ease a kind travels by when none is given, or null when it is none of them.
export function defaultEase(kind: TransitionKind, isIn: boolean): Ease | null {
  const own = travel(kind, isIn);
  return NAMED.find((ease) => travel(kind, isIn, ease).every((frame, i) => frame === own[i])) ?? null;
}

// The kinds grouped by how they travel when left alone: those that slow into rest (ease out on the way in, ease in on
// the way out), those that ease in and out both ways, and those that run evenly. Any kind that fits none is listed
// under other, which the tests that read this expect to be empty.
export function defaultEaseGroups(): { slow: TransitionKind[]; inOut: TransitionKind[]; even: TransitionKind[]; other: TransitionKind[] } {
  const groups = { slow: [] as TransitionKind[], inOut: [] as TransitionKind[], even: [] as TransitionKind[], other: [] as TransitionKind[] };
  for (const kind of TransitionKind.options) {
    const [into, out] = [defaultEase(kind, true), defaultEase(kind, false)];
    if (into === "ease_out" && out === "ease_in") groups.slow.push(kind);
    else if (into === "ease_in_out" && out === "ease_in_out") groups.inOut.push(kind);
    else if (into === "linear" && out === "linear") groups.even.push(kind);
    else groups.other.push(kind);
  }
  return groups;
}

// "slide, spin and custom".
export const andList = (names: readonly string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
