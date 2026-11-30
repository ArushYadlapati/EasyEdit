import type { CameraClip, Clip, KeyframeProp } from "./types";

// Cameras: clips with no picture that move every clip on the tracks under their own (types.ts CameraClip). This file
// has what the rest needs to know about them: what a camera keys, how near each kind of clip is to it, and a new
// camera. Pure.

// What a camera's keyframes may key: where it looks, its zoom and its roll.
export const CAMERA_PROPS: readonly KeyframeProp[] = ["x", "y", "scale", "rotation"];

// The depth a clip has when it says none: it moves with the camera.
export const DEPTH_DEFAULT = 1;

// The clips a camera moves: every clip that is placed on the frame, but captions (drawn from their lines), an
// adjustment layer (which changes the frame where it stands) and a camera itself. An empty slot draws nothing.
export type DepthClip = Extract<Clip, { type: "video" | "image" | "text" | "shape" | "nest" | "light" }>;
export function takesDepth<C extends Pick<Clip, "type">>(clip: C): clip is Extract<C, { type: DepthClip["type"] }> {
  return clip.type === "video" || clip.type === "image" || clip.type === "text" || clip.type === "shape" || clip.type === "nest" || clip.type === "light";
}

// How near a clip is to the camera: its own depth, else 1.
export function depthOf(clip: { depth?: number }): number {
  return clip.depth ?? DEPTH_DEFAULT;
}

export function isCamera(clip: Pick<Clip, "type"> | undefined): clip is CameraClip {
  return clip?.type === "camera";
}
