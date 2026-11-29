"use client";

import { useCallback } from "react";
import { mediaLengthFrames } from "@/lib/editor/media-clips";
import { fitSpeedOps } from "@/lib/editor/speed";
import { isMediaClip, type Clip, type OpInput } from "@/lib/timeline";
import { useEditorStore } from "./context";
import { useMedia } from "./media/media-context";

// What a change to a clip's speed keyframes is passed through before it is made, wherever keyframes are edited by
// hand: the clip keeps its length, and is cut back to end where its file does when the new curve would play past it
// (fitSpeedOps). Any other change comes back as it is.
export function useSpeedFit(): (clip: Clip, ops: OpInput[]) => OpInput[] {
  const store = useEditorStore();
  const { library } = useMedia();
  return useCallback(
    (clip, ops) => (isMediaClip(clip) ? fitSpeedOps(clip, ops, mediaLengthFrames(library.getState().assets[clip.assetId], store.getState().doc.fps)) : ops),
    [store, library],
  );
}
