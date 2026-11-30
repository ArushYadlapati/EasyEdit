import { describe, expect, it } from "vitest";
import { LastingTrouble, nextToMeasure, startMediaAnalysis, type Measured, type RunnerDeps } from "@/lib/analysis/runner";
import type { AssetView } from "@/lib/media/types";
import { SONG_ANALYSIS, VIDEO_ANALYSIS } from "./fixtures";

const asset = (id: string, over: Partial<AssetView> = {}): AssetView => ({
  id,
  kind: "video",
  name: id,
  fileName: `${id}.mp4`,
  sizeBytes: 1000,
  status: "ready",
  removed: false,
  durationMs: 12_500,
  width: 1080,
  height: 1920,
  fps: 30,
  hasAudio: true,
  originalFileId: `drive-${id}`,
  previewStatus: "ready",
  previewFileId: null,
  posterFileId: null,
  event: null,
  uploadedBy: "u1",
  uploadedByName: "Ada",
  createdAt: "2026-11-29T10:00:00.000Z",
  ...over,
});

const byId = (...list: AssetView[]) => Object.fromEntries(list.map((a) => [a.id, a]));

describe("which file is measured next", () => {
  it("takes the open project's files first, in their order, then the newest", () => {
    const assets = byId(
      asset("old", { createdAt: "2026-11-01T00:00:00.000Z" }),
      asset("new", { createdAt: "2026-11-28T00:00:00.000Z" }),
      asset("used", { createdAt: "2026-10-01T00:00:00.000Z" }),
    );
    expect(nextToMeasure(assets, new Set(), ["used"])?.id).toBe("used");
    expect(nextToMeasure(assets, new Set(["used"]), ["used"])?.id).toBe("new");
    expect(nextToMeasure(assets, new Set(["used", "new", "old"]), [])).toBeNull();
  });

  it("never takes an image, an unfinished upload or a removed file", () => {
    const assets = byId(
      asset("photo", { kind: "image" }),
      asset("uploading", { status: "uploading", originalFileId: null }),
      asset("gone", { removed: true }),
    );
    expect(nextToMeasure(assets, new Set(), ["photo", "gone"])).toBeNull();
  });
});

// A runner over a library that can change, whose every wait is instant.
function harness(assets: AssetView[], over: Partial<RunnerDeps> = {}) {
  let state = { assets: byId(...assets), loaded: true };
  const listeners = new Set<() => void>();
  const saved: { id: string; result: Measured | { failed: string } }[] = [];
  const measuredOrder: string[] = [];
  const deps: RunnerDeps = {
    library: {
      getState: () => state,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    measured: async () => [],
    measure: async (a) => {
      measuredOrder.push(a.id);
      return { analysis: a.kind === "audio" ? SONG_ANALYSIS : VIDEO_ANALYSIS, sheet: null };
    },
    save: async (id, result) => {
      saved.push({ id, result });
      return true;
    },
    wanted: () => [],
    canWork: () => true,
    sleep: () => new Promise((resolve) => setTimeout(resolve, 0)), // a real wait, so a loop that waits lets the test run
    ...over,
  };
  const timing = { startAfterMs: 0, betweenMs: 0, busyRetryMs: 0 };
  const add = (a: AssetView) => {
    state = { ...state, assets: { ...state.assets, [a.id]: a } };
    for (const l of [...listeners]) l();
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
  return { deps, timing, saved, measuredOrder, add, settle };
}

describe("measuring in the background", () => {
  it("measures each file once, skips the ones already measured, and saves each", async () => {
    const h = harness([asset("a"), asset("b"), asset("song", { kind: "audio" })], { measured: async () => ["b"] });
    const stop = startMediaAnalysis(h.deps, h.timing);
    await h.settle();
    stop();
    expect(h.measuredOrder.sort()).toEqual(["a", "song"]);
    expect(h.saved.map((s) => s.id).sort()).toEqual(["a", "song"]);
  });

  it("measures a new upload once it is ready", async () => {
    const h = harness([]);
    const stop = startMediaAnalysis(h.deps, h.timing);
    await h.settle();
    h.add(asset("fresh"));
    await h.settle();
    stop();
    expect(h.measuredOrder).toEqual(["fresh"]);
  });

  it("keeps why for lasting trouble, and tries passing trouble again another time", async () => {
    const h = harness([asset("broken"), asset("flaky")], {
      measure: async (a) => {
        if (a.id === "broken") throw new LastingTrouble("No frame of the video could be read.");
        throw new Error("network");
      },
    });
    const stop = startMediaAnalysis(h.deps, h.timing);
    await h.settle();
    stop();
    expect(h.saved).toEqual([{ id: "broken", result: { failed: "No frame of the video could be read." } }]);
  });

  it("waits while the tab is busy, and does nothing when the server can't be asked", async () => {
    let busy = true;
    const h = harness([asset("a")], { canWork: () => !busy });
    const stop = startMediaAnalysis(h.deps, h.timing);
    await h.settle();
    expect(h.measuredOrder).toEqual([]);
    busy = false;
    await h.settle();
    stop();
    expect(h.measuredOrder).toEqual(["a"]);

    const offline = harness([asset("a")], { measured: async () => null });
    const stopOffline = startMediaAnalysis(offline.deps, offline.timing);
    await offline.settle();
    stopOffline();
    expect(offline.measuredOrder).toEqual([]);
  });

  it("saves nothing once stopped, even mid-file", async () => {
    let release: () => void = () => undefined;
    const h = harness([asset("a")], {
      measure: (_a, signal) =>
        new Promise<Measured>((resolve, reject) => {
          release = () => resolve({ analysis: VIDEO_ANALYSIS, sheet: null });
          signal.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError")));
        }),
    });
    const stop = startMediaAnalysis(h.deps, h.timing);
    await h.settle();
    stop();
    release();
    await h.settle();
    expect(h.saved).toEqual([]);
  });
});

describe("measuring when the tab gets busy, or another editor measures first", () => {
  it("puts a file down when the tab gets busy mid-file, and takes it up again", async () => {
    let busy = false;
    let tries = 0;
    const h = harness([asset("a")], {
      canWork: () => !busy,
      measure: (_a, signal) =>
        new Promise<Measured>((resolve, reject) => {
          tries++;
          if (tries > 1) return resolve({ analysis: VIDEO_ANALYSIS, sheet: null });
          busy = true; // playback starts while the first try is reading the file
          signal.addEventListener("abort", () => reject(new DOMException("put down", "AbortError")));
        }),
    });
    const stop = startMediaAnalysis(h.deps, { startAfterMs: 0, betweenMs: 0, busyRetryMs: 5 });
    await h.settle();
    expect(h.saved).toEqual([]);
    busy = false;
    await h.settle();
    stop();
    expect(tries).toBe(2);
    expect(h.saved.map((s) => s.id)).toEqual(["a"]);
  });

  it("skips a file another editor measured since the runner started", async () => {
    let calls = 0;
    const h = harness([asset("a"), asset("b")], { measured: async () => (++calls === 1 ? [] : ["a"]) });
    const stop = startMediaAnalysis(h.deps, h.timing);
    await h.settle();
    stop();
    expect(h.measuredOrder).toEqual(["b"]);
  });
});
