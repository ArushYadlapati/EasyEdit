"use client";

import { useCallback } from "react";
import { followClip, followMask, stickClip, type FollowDeps } from "@/lib/editor/follow-job";
import type { ScanStep } from "@/lib/editor/scan-step";
import { useEditorStore } from "./context";
import { scanFrames } from "./media/frame-decode";
import { useMedia } from "./media/media-context";
import { useTextMeasure } from "./text-measure";
import { useScanJob } from "./use-scan-job";

// What the follow jobs read with: the project, its media and this browser's copy of their files, the frame reader,
// and what a clip's own box is measured with.
function useFollowDeps(): () => FollowDeps {
  const store = useEditorStore();
  const { library, files } = useMedia();
  const measure = useTextMeasure();
  return useCallback((): FollowDeps => {
    const asset = (assetId: string) => library.getState().assets[assetId];
    return {
      store,
      asset,
      readFile: async (fileId) => {
        const got = await files.get(fileId);
        return got.ok ? got.blob : null;
      },
      scan: scanFrames,
      sizer: {
        source(clip) {
          const found = asset(clip.assetId);
          return found && found.width && found.height ? { width: found.width, height: found.height } : null;
        },
        measure,
      },
    };
  }, [store, library, files, measure]);
}

// Follow and Stick to the background for the inspector: runs either for a text, a shape or an image (follow-job.ts
// has what they do), says how far it is, and can be cancelled. One look at a video at a time for a clip.
// follow(turn): its size and turn follow too. stick(depth): how much of the camera's move it takes.
// doing: which of the two is running, with its step.
export function useFollow(clipId: string): {
  follow(turn: boolean): Promise<void>;
  stick(depth: number): Promise<void>;
  cancel(): void;
  doing: { kind: "follow" | "stick"; step: ScanStep } | null;
  busy: boolean;
} {
  const deps = useFollowDeps();
  const { job, start, cancel } = useScanJob(clipId);
  const follow = useCallback((turn: boolean) => start("follow", (run) => followClip(deps(), clipId, { ...run, turn })), [start, deps, clipId]);
  const stick = useCallback((depth: number) => start("stick", (run) => stickClip(deps(), clipId, { ...run, depth })), [start, deps, clipId]);
  const doing: { kind: "follow" | "stick"; step: ScanStep } | null = job && (job.kind === "follow" || job.kind === "stick") ? { kind: job.kind, step: job.step } : null;
  return { follow, stick, cancel, doing, busy: job !== null };
}

// A mask that follows, for the Mask section of a video or an adjustment layer: its middle kept on what is under it
// in the video. It shares the clip's one look at a video at a time with Stabilize and Reframe, so step is its own
// only, and busy says whether any of them is running.
export function useMaskFollow(clipId: string): { follow(): Promise<void>; cancel(): void; step: ScanStep | null; busy: boolean } {
  const deps = useFollowDeps();
  const { job, start, cancel } = useScanJob(clipId);
  const follow = useCallback(() => start("mask", (run) => followMask(deps(), clipId, run)), [start, deps, clipId]);
  return { follow, cancel, step: job?.kind === "mask" ? job.step : null, busy: job !== null };
}
