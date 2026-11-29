"use client";

import { useCallback } from "react";
import { followClip, type FollowDeps } from "@/lib/editor/follow-job";
import type { ScanStep } from "@/lib/editor/scan-step";
import { useEditorStore } from "./context";
import { scanFrames } from "./media/frame-decode";
import { useMedia } from "./media/media-context";
import { useTextMeasure } from "./text-measure";
import { useScanJob } from "./use-scan-job";

// Follow for the inspector: runs it for a text, a shape or an image (follow-job.ts has what it does), says how far
// it is, and can be cancelled. One look at a video at a time for a clip. turn: its size and turn follow too.
export function useFollow(clipId: string): { follow(turn: boolean): Promise<void>; cancel(): void; step: ScanStep | null; busy: boolean } {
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
  return { follow, cancel, step: job?.kind === "follow" ? job.step : null, busy: job !== null };
}
