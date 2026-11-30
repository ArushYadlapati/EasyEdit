"use client";

import { useCallback, useSyncExternalStore } from "react";
import { scanJobs, type ScanJob, type ScanWork } from "@/lib/editor/scan-jobs";
import { useEditorStore } from "./context";

// The long look at a video running for a clip, if one is (Follow, Stick to the background, Stabilize, Reframe): what
// it is and how far, starting one, and stopping it. It is the project's, not this inspector's: it goes on while
// another clip is selected, and is found again here when this one is.
export function useScanJob(clipId: string): { job: ScanJob | null; start(kind: string, work: ScanWork): Promise<void>; cancel(): void } {
  const store = useEditorStore();
  const jobs = scanJobs(store);
  const job = useSyncExternalStore(
    jobs.subscribe,
    () => jobs.of(clipId),
    () => null,
  );
  const start = useCallback((kind: string, work: ScanWork) => jobs.run(clipId, kind, work), [jobs, clipId]);
  const cancel = useCallback(() => jobs.cancel(clipId), [jobs, clipId]);
  return { job, start, cancel };
}
