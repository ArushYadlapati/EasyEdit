import { scanPercent, type ScanStep } from "./scan-step";
import type { EditorStore } from "./store";

// The long looks at a video that are running for a project's clips (Follow, Stick to the background, Stabilize,
// Reframe), kept apart from the inspector that started them. One goes on when its clip is no longer selected, as
// it always has; and when the clip is selected again the inspector finds it here, with how far it is and a way to
// stop it. One at a time for a clip: two would each write the same clip.

export type ScanJob = { kind: string; step: ScanStep };
// signal: aborted when the job is to stop. onStep: says how far it is.
export type ScanWork = (job: { signal: AbortSignal; onStep(step: ScanStep): void }) => Promise<void>;
export type ScanJobs = {
  // The job running for a clip, the same object until what it shows changes.
  of(clipId: string): ScanJob | null;
  subscribe(changed: () => void): () => void;
  // Runs the work for a clip, unless one is running for it already. Settles when the work has ended.
  run(clipId: string, kind: string, work: ScanWork): Promise<void>;
  cancel(clipId: string): void;
};

const BOARDS = new WeakMap<EditorStore, ScanJobs>();

// The board of a project's editor.
export function scanJobs(store: EditorStore): ScanJobs {
  const kept = BOARDS.get(store);
  if (kept) return kept;
  const running = new Map<string, { job: ScanJob; control: AbortController }>();
  const watchers = new Set<() => void>();
  const tell = () => watchers.forEach((changed) => changed());
  const board: ScanJobs = {
    of: (clipId) => running.get(clipId)?.job ?? null,
    subscribe(changed) {
      watchers.add(changed);
      return () => void watchers.delete(changed);
    },
    async run(clipId, kind, work) {
      if (running.has(clipId)) return;
      const entry = { job: { kind, step: { stage: "reading" } as ScanStep }, control: new AbortController() };
      running.set(clipId, entry);
      tell();
      try {
        await work({
          signal: entry.control.signal,
          onStep(step) {
            // A frame read is not news: only a percent that was not shown yet is.
            if (entry.control.signal.aborted || scanPercent(step) === scanPercent(entry.job.step)) return;
            entry.job = { kind, step };
            tell();
          },
        });
      } finally {
        running.delete(clipId);
        tell();
      }
    },
    cancel: (clipId) => running.get(clipId)?.control.abort(),
  };
  BOARDS.set(store, board);
  return board;
}
