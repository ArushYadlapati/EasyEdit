"use client";

import { useCallback } from "react";
import { followClip, stickClip, type FollowDeps } from "@/lib/editor/follow-job";
import type { ScanStep } from "@/lib/editor/scan-step";
import { useEditorStore } from "./context";
import { scanFrames } from "./media/frame-decode";
import { useMedia } from "./media/media-context";
import { useTextMeasure } from "./text-measure";
import { useScanJob } from "./use-scan-job";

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
  const store = useEditorStore();
  const { library, files } = useMedia();
  const measure = useTextMeasure();
  const { job, start, cancel } = useScanJob(clipId);

  const deps = useCallback((): FollowDeps => {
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

  const follow = useCallback((turn: boolean) => start("follow", (run) => followClip(deps(), clipId, { ...run, turn })), [start, deps, clipId]);
  const stick = useCallback((depth: number) => start("stick", (run) => stickClip(deps(), clipId, { ...run, depth })), [start, deps, clipId]);
  const doing: { kind: "follow" | "stick"; step: ScanStep } | null = job && (job.kind === "follow" || job.kind === "stick") ? { kind: job.kind, step: job.step } : null;
  return { follow, stick, cancel, doing, busy: job !== null };
}
