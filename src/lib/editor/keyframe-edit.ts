import { CROP_KEY_MAX, SPEED_KEY_MAX, SPEED_KEY_MIN, TILT_PERSPECTIVE, type AdjustKey, type Clip, type ColorClip, type Crop, type KeyframeProp, type MediaClip, type OpInput, type TextClip, type Tilt, type Transform } from "@/lib/timeline";
import { CROP_PROPS, CROP_SIDE, KEYFRAME_PROPS, MASK_PART, TRANSFORM_PROPS, basePatch, effectiveTransform, isKeyframed, keyframeAt, propValue, removeKeyframe, setKeyframe, type MaskProp, type TiltProp } from "@/lib/timeline/keyframes";

// Making and changing a clip's keyframes from the editor. Frames given here are timeline frames; a keyframe's `at`
// counts from the clip's start.

// none: the property is not keyframed; elsewhere: it is, but not at this frame; here: a keyframe sits at this frame.
export type KeyState = "none" | "elsewhere" | "here";

const KEN_BURNS_ZOOM = 1.15;

const round4 = (n: number) => Number(n.toFixed(4));

export function keyState(clip: Clip, prop: KeyframeProp, frame: number): KeyState {
  if (!isKeyframed(clip, prop)) return "none";
  return keyframeAt(clip, prop, frame - clip.start) ? "here" : "elsewhere";
}

// The frame inside the clip nearest the playhead, so an edit made while the playhead is off the clip keys a frame
// people can see.
export function clipFrame(clip: Clip, playhead: number): number {
  return Math.min(Math.max(playhead, clip.start), clip.start + clip.duration - 1);
}

// Adds a keyframe at the frame with the value shown there, or removes the one already there. Removing the last one
// also puts its value on the transform (or, for volume, on the clip), which the property falls back to, so the clip
// stays as it was.
export function toggleKeyframeOps(clip: Clip, prop: KeyframeProp, frame: number): OpInput[] {
  const at = frame - clip.start;
  const list = clip.keyframes?.[prop] ?? [];
  // A clip's own speed has no bounds, but a keyed one does: a first speed keyframe is the nearest speed it may be.
  const shown = propValue(clip, prop, frame);
  const value = prop === "speed" ? Math.min(SPEED_KEY_MAX, Math.max(SPEED_KEY_MIN, shown)) : shown;
  if (keyState(clip, prop, frame) !== "here") {
    return [{ op: "update_clip", clipId: clip.id, patch: { keyframes: { [prop]: setKeyframe(list, at, value) } } }];
  }
  const next = removeKeyframe(list, at);
  const patch: Record<string, unknown> = { keyframes: { [prop]: next } };
  if (next.length === 0) Object.assign(patch, basePatch(clip, prop, value));
  return [{ op: "update_clip", clipId: clip.id, patch }];
}

// A clip's volume set at a frame: a keyframe there when its volume is keyframed, else its volume.
export function writeVolumeOps(clip: MediaClip, frame: number, volume: number): OpInput[] {
  if (!isKeyframed(clip, "volume")) return [{ op: "update_clip", clipId: clip.id, patch: { volume } }];
  return [{ op: "update_clip", clipId: clip.id, patch: { keyframes: { volume: setKeyframe(clip.keyframes!.volume!, frame - clip.start, volume) } } }];
}

// One of a picture's colour changes or stylised effects set at a frame: a keyframe there when it is keyframed, else
// the clip's own value.
export function writeAdjustOps(clip: ColorClip, frame: number, key: AdjustKey, value: number): OpInput[] {
  if (!isKeyframed(clip, key)) return [{ op: "update_clip", clipId: clip.id, patch: { adjust: { [key]: value } } }];
  return [{ op: "update_clip", clipId: clip.id, patch: { keyframes: { [key]: setKeyframe(clip.keyframes![key]!, frame - clip.start, value) } } }];
}

// A part of a picture's mask set at a frame: a keyframe there when that part is keyframed, else the mask's own value,
// with the mask sent whole as it always is. [] for a clip with no mask.
export function writeMaskOps(clip: ColorClip, frame: number, prop: MaskProp, value: number): OpInput[] {
  if (isKeyframed(clip, prop)) return [{ op: "update_clip", clipId: clip.id, patch: { keyframes: { [prop]: setKeyframe(clip.keyframes![prop]!, frame - clip.start, value) } } }];
  return clip.mask ? [{ op: "update_clip", clipId: clip.id, patch: { mask: { ...clip.mask, [MASK_PART[prop]]: value } } }] : [];
}

// The room between a text's letters set at a frame: a keyframe there when it is keyframed, else the style's own.
export function writeLetterSpacingOps(clip: TextClip, frame: number, value: number): OpInput[] {
  if (!isKeyframed(clip, "letterSpacing")) return [{ op: "update_clip", clipId: clip.id, patch: { style: { letterSpacing: value } } }];
  return [{ op: "update_clip", clipId: clip.id, patch: { keyframes: { letterSpacing: setKeyframe(clip.keyframes!.letterSpacing!, frame - clip.start, value) } } }];
}

// A clip's own tilt as the editor sends it: none when both turns are 0 and the eye is the usual one, since that is
// flat, as no tilt is; the usual eye is left out, as a tilt that never set one has it.
export function ownTilt(x: number, y: number, perspective?: number): Tilt | null {
  const eye = perspective === undefined || perspective === TILT_PERSPECTIVE ? null : perspective;
  if (x === 0 && y === 0 && eye === null) return null;
  return eye === null ? { x, y } : { x, y, perspective: eye };
}

// The clip's own tilt with one of its turns set, and its other turn and its eye as they are: a tilt is one value, so
// it is sent whole.
export function turnedTilt(clip: Clip, prop: TiltProp, value: number): Tilt | null {
  const { tilt } = basePatch(clip, prop, value) as { tilt?: Tilt | null };
  return tilt ? ownTilt(tilt.x, tilt.y, tilt.perspective) : null;
}

// One of a clip's turns in depth set at a frame: a keyframe there when that turn is keyframed, else on the clip's own
// tilt.
export function writeTiltOps(clip: Clip, frame: number, prop: TiltProp, value: number): OpInput[] {
  if (!isKeyframed(clip, prop)) return [{ op: "update_clip", clipId: clip.id, patch: { tilt: turnedTilt(clip, prop, value) } }];
  return [{ op: "update_clip", clipId: clip.id, patch: { keyframes: { [prop]: setKeyframe(clip.keyframes![prop]!, frame - clip.start, value) } } }];
}

// A change to the clip's transform made at a frame: each keyframed property gets a keyframe there, and everything
// else (an un-keyframed property, the crop, the stretch) goes on the transform, all in one update_clip.
export function writeTransformOps(clip: Clip, frame: number, patch: Partial<Transform>): OpInput[] {
  const transform: Record<string, unknown> = {};
  const keyframes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    const prop = TRANSFORM_PROPS.find((p) => p === key);
    if (prop && isKeyframed(clip, prop)) keyframes[prop] = setKeyframe(clip.keyframes![prop]!, frame - clip.start, value as number);
    else if (key === "crop" && value && CROP_PROPS.some((side) => isKeyframed(clip, side))) {
      // A crop with keyed sides: each keyed side gets a keyframe here, and the rest stay on the transform's own crop.
      const crop = value as Crop;
      const base = { left: 0, top: 0, right: 0, bottom: 0, ...clip.transform.crop };
      for (const side of CROP_PROPS) {
        const wanted = Math.min(CROP_KEY_MAX, Math.max(0, crop[CROP_SIDE[side]]));
        if (isKeyframed(clip, side)) keyframes[side] = setKeyframe(clip.keyframes![side]!, frame - clip.start, wanted);
        else base[CROP_SIDE[side]] = crop[CROP_SIDE[side]];
      }
      if (JSON.stringify(base) !== JSON.stringify({ left: 0, top: 0, right: 0, bottom: 0, ...clip.transform.crop })) transform.crop = base;
    } else transform[key] = value;
  }
  const out: Record<string, unknown> = {};
  if (Object.keys(transform).length > 0) out.transform = transform;
  if (Object.keys(keyframes).length > 0) out.keyframes = keyframes;
  return Object.keys(out).length > 0 ? [{ op: "update_clip", clipId: clip.id, patch: out }] : [];
}

// The timeline frame of the nearest keyframe of any property before or after the frame. Keyframes outside the clip,
// which a trim can leave, only shape the curve, so they are skipped.
export function neighbourKeyframe(clip: Clip, frame: number, dir: "prev" | "next"): number | null {
  const end = clip.start + clip.duration;
  let best: number | null = null;
  for (const prop of KEYFRAME_PROPS) {
    for (const k of clip.keyframes?.[prop] ?? []) {
      const at = clip.start + k.at;
      if (at < clip.start || at >= end) continue;
      if (dir === "prev" ? at < frame && (best === null || at > best) : at > frame && (best === null || at < best)) best = at;
    }
  }
  return best;
}

// A slow push in: the scale keyed from what the clip shows at its start to 1.15 times that on its last frame.
export function kenBurnsOps(clip: MediaClip): OpInput[] {
  const base = effectiveTransform(clip, clip.start).scale;
  const scale = [
    { at: 0, value: base },
    { at: Math.max(1, clip.duration - 1), value: round4(base * KEN_BURNS_ZOOM) },
  ];
  return [{ op: "update_clip", clipId: clip.id, patch: { keyframes: { scale } } }];
}
