"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { kenBurns, toggleKeyframe } from "@/lib/editor/actions";
import { clipFrame, keyState, neighbourKeyframe, type KeyState } from "@/lib/editor/keyframe-edit";
import { findClip, viewDoc, type EditorState } from "@/lib/editor/store";
import { useSpeedFit } from "./use-speed-fit";
import type { Clip, KeyframeProp } from "@/lib/timeline";
import { useEditor, useEditorStore } from "./context";

export const PROP_LABEL: Record<KeyframeProp, string> = {
  x: "X",
  y: "Y",
  scale: "Scale",
  rotation: "Rotation",
  opacity: "Opacity",
  volume: "Volume",
  brightness: "Brightness",
  contrast: "Contrast",
  saturation: "Saturation",
  temperature: "Warmth",
  hue: "Hue",
  blur: "Blur",
  vignette: "Vignette",
  sharpen: "Sharpen",
  grain: "Film grain",
  pixelate: "Pixelate",
  split: "Color split",
  glitch: "Glitch",
  vhs: "VHS",
  glow: "Glow",
  glowSpread: "Glow spread",
  glowThreshold: "Glow threshold",
  dirBlur: "Directional blur",
  dirBlurAngle: "Blur direction",
  zoomBlur: "Zoom blur",
  maskX: "Mask X",
  maskY: "Mask Y",
  maskWidth: "Mask width",
  maskHeight: "Mask height",
  speed: "Speed",
  letterSpacing: "Letter spacing",
  tiltX: "Lean back",
  tiltY: "Turn",
  cropLeft: "Crop left",
  cropTop: "Crop top",
  cropRight: "Crop right",
  cropBottom: "Crop bottom",
};

// A camera's keyframes by the names its fields go by: where it looks, its zoom and its roll.
const CAMERA_KEY_LABEL: Partial<Record<KeyframeProp, string>> = { x: "Look at X", y: "Look at Y", scale: "Zoom", rotation: "Roll" };

// What a keyframed property of this kind of clip is called, in Inspect and in the Effects tab.
export function keyframeName(clip: Pick<Clip, "type">, prop: KeyframeProp): string {
  return (clip.type === "camera" ? CAMERA_KEY_LABEL[prop] : undefined) ?? PROP_LABEL[prop];
}

function stateOf(s: EditorState, clipId: string, prop: KeyframeProp): KeyState {
  const clip = findClip(viewDoc(s), clipId)?.clip;
  return clip ? keyState(clip, prop, clipFrame(clip, s.playhead)) : "none";
}

// A diamond: filled when a keyframe sits at the playhead, hollow when the property is keyframed elsewhere, dim when it
// is not keyframed.
function Diamond({ state }: { state: KeyState }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill={state === "here" ? "currentColor" : "none"} stroke="currentColor" strokeLinejoin="round" className={state === "none" ? "opacity-50" : undefined}>
      <path d="M8 2.5 13.5 8 8 13.5 2.5 8Z" />
    </svg>
  );
}

// Adds a keyframe of the property at the playhead, or removes the one there; its name says which a click does.
// name: what the property is called beside it, when not its usual name.
export function KeyframeButton({ clipId, prop, name = PROP_LABEL[prop] }: { clipId: string; prop: KeyframeProp; name?: string }) {
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.canEdit);
  const state = useEditor((s) => stateOf(s, clipId, prop));
  const fit = useSpeedFit();
  return (
    <IconButton
      label={`${state === "here" ? "Remove" : "Add"} ${name} keyframe`}
      pressed={state === "here"}
      data-key={state}
      data-edit-control
      disabled={!canEdit}
      className={state === "elsewhere" ? "text-ed-text" : undefined}
      onClick={() => toggleKeyframe(store, clipId, prop, fit)}
    >
      <Diamond state={state} />
    </IconButton>
  );
}

// ◀ ▶: the playhead to the clip's previous or next keyframe of any property. Seeking changes nothing, so viewers have
// them too.
export function KeyframeSteps({ clipId }: { clipId: string }) {
  const store = useEditorStore();
  const prev = useEditor((s) => {
    const clip = findClip(viewDoc(s), clipId)?.clip;
    return clip ? neighbourKeyframe(clip, s.playhead, "prev") : null;
  });
  const next = useEditor((s) => {
    const clip = findClip(viewDoc(s), clipId)?.clip;
    return clip ? neighbourKeyframe(clip, s.playhead, "next") : null;
  });
  function go(frame: number | null) {
    if (frame === null) return;
    const state = store.getState();
    state.pause();
    state.seek(frame);
  }
  return (
    <div className="flex items-center">
      <IconButton label="Previous keyframe" disabled={prev === null} onClick={() => go(prev)}>
        <ChevronLeft />
      </IconButton>
      <IconButton label="Next keyframe" disabled={next === null} onClick={() => go(next)}>
        <ChevronRight />
      </IconButton>
    </div>
  );
}

// A slow push in on an image, as scale keyframes across the clip.
export function KenBurnsButton({ clipId }: { clipId: string }) {
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.canEdit);
  return (
    <Button
      data-edit-control
      disabled={!canEdit}
      title="Slow zoom in across the clip (replaces its scale keyframes)"
      onClick={() => kenBurns(store, clipId)}
    >
      Ken Burns
    </Button>
  );
}
