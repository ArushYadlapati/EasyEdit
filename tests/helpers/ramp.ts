import { DEFAULT_TRANSFORM, type Keyframe, type MediaClip } from "@/lib/timeline";

// A media clip for a test of the clock: a video on frames 0 to 60 from the start of its file, as recorded, unless
// `extra` says otherwise.
export const media = (extra: Record<string, unknown> = {}): MediaClip =>
  ({ id: "c1", type: "video", assetId: "a", start: 0, duration: 60, in: 0, speed: 1, volume: 1, transform: { ...DEFAULT_TRANSFORM }, ...extra }) as MediaClip;

// The same clip with its speed keyed: these keyframes take the place of its speed.
export const ramped = (speed: Keyframe[], extra: Record<string, unknown> = {}): MediaClip => {
  const { keyframes, ...rest } = extra as { keyframes?: Record<string, unknown> };
  return media({ ...rest, keyframes: { ...keyframes, speed } });
};

// A ramp from as recorded to three times as fast over a clip's first 60 frames: 120 frames of footage in all, a mean
// of twice the speed. Half way (frame 30) it plays at twice the speed and has used 45 frames.
export const UP: Keyframe[] = [
  { at: 0, value: 1 },
  { at: 60, value: 3 },
];
