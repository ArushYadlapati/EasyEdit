import type { AssetView } from "@/lib/media/types";
import type { MediaAnalysis } from "./types";

// Measures the space's media in the background while someone has the editor open, one file at a time, so an agent
// can read what is in each (src/lib/analysis/types.ts). The files the open project uses go first, then the newest.
// It waits a while after the editor opens, pauses while the tab can't spare the work (hidden, playing, exporting),
// and waits for new uploads when nothing is left. Pure: everything it touches comes in as deps.

export type Measured = { analysis: MediaAnalysis; sheet: Blob | null };
// A measuring that couldn't finish for a reason that will not change (an unreadable file, too long), with the words
// kept for it; anything else thrown is taken as passing trouble, and the file is tried again next time the editor opens.
export class LastingTrouble extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "LastingTrouble";
  }
}

export type RunnerDeps = {
  library: { getState(): { assets: Record<string, AssetView>; loaded: boolean }; subscribe(listener: () => void): () => void };
  measured(): Promise<string[] | null>; // the files already measured; null when the server couldn't be asked
  measure(asset: AssetView, signal: AbortSignal): Promise<Measured>;
  save(assetId: string, result: Measured | { failed: string }): Promise<boolean>;
  wanted(): readonly string[]; // the files of the open project, in the order they come in it
  canWork(): boolean;
  sleep(ms: number, signal: AbortSignal): Promise<void>;
};

export type RunnerTiming = { startAfterMs: number; betweenMs: number; busyRetryMs: number };
export const RUNNER_TIMING: RunnerTiming = { startAfterMs: 8000, betweenMs: 2000, busyRetryMs: 3000 };

const measurable = (a: AssetView) => (a.kind === "video" || a.kind === "audio") && a.status === "ready" && !a.removed && a.originalFileId !== null;

// The next file to measure: the open project's first, then the newest of the rest. null when none is left.
export function nextToMeasure(assets: Record<string, AssetView>, done: ReadonlySet<string>, wanted: readonly string[]): AssetView | null {
  for (const id of wanted) {
    const asset = assets[id];
    if (asset && measurable(asset) && !done.has(id)) return asset;
  }
  const rest = Object.values(assets).filter((a) => measurable(a) && !done.has(a.id));
  rest.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || (a.id < b.id ? -1 : 1));
  return rest[0] ?? null;
}

const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

// Starts measuring; the function it answers stops it, at once, mid-file too.
export function startMediaAnalysis(deps: RunnerDeps, timing: RunnerTiming = RUNNER_TIMING): () => void {
  const stop = new AbortController();
  const { signal } = stop;

  // Until the library changes (or the runner stops).
  const libraryChange = () =>
    new Promise<void>((resolve) => {
      const unsubscribe = deps.library.subscribe(() => {
        unsubscribe();
        resolve();
      });
      signal.addEventListener("abort", () => {
        unsubscribe();
        resolve();
      });
    });

  async function run(): Promise<void> {
    await deps.sleep(timing.startAfterMs, signal);
    while (!signal.aborted && !deps.library.getState().loaded) await libraryChange();
    if (signal.aborted) return;
    const already = await deps.measured();
    if (already === null || signal.aborted) return;
    const done = new Set(already);
    while (!signal.aborted) {
      const asset = nextToMeasure(deps.library.getState().assets, done, deps.wanted());
      if (!asset) {
        await libraryChange();
        continue;
      }
      if (!deps.canWork()) {
        await deps.sleep(timing.busyRetryMs, signal);
        continue;
      }
      done.add(asset.id);
      try {
        const result = await deps.measure(asset, signal);
        if (signal.aborted) return;
        await deps.save(asset.id, result);
      } catch (error) {
        if (signal.aborted || isAbort(error)) return;
        if (error instanceof LastingTrouble) await deps.save(asset.id, { failed: error.reason });
      }
      await deps.sleep(timing.betweenMs, signal);
    }
  }

  run().catch(() => undefined);
  return () => stop.abort();
}
