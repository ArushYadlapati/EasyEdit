import { startMediaAnalysis, type Measured } from "@/lib/analysis/runner";
import { packBytes } from "@/lib/color/cube";
import type { EditorStore } from "@/lib/editor/store";
import { isMediaClip } from "@/lib/timeline";
import { everyClip } from "@/lib/timeline/nest";
import type { MediaServices } from "../editor/media/media-context";
import { browserAnalyzeDeps } from "../style/analyze-video";
import { listenOffPage } from "./listen-client";
import { measureMedia } from "./measure-media";

// Starts measuring the space's media in the background of an open editor, for agents (src/lib/analysis/runner.ts):
// only for someone who may change the space's media, and only while the tab is shown and not playing or exporting.
// Answers the function that stops it.
export function startMeasuring(spaceId: string, media: MediaServices, store: EditorStore): () => void {
  const deps = { ...browserAnalyzeDeps(media), listen: listenOffPage };
  const space = encodeURIComponent(spaceId);
  return startMediaAnalysis({
    library: media.library,
    measured: async () => {
      try {
        const response = await fetch(`/api/analysis?space=${space}`, { cache: "no-store" });
        if (!response.ok) return null;
        const body = (await response.json()) as { assetIds?: unknown };
        return Array.isArray(body.assetIds) ? body.assetIds.filter((id): id is string => typeof id === "string") : null;
      } catch {
        return null;
      }
    },
    measure: (asset, signal) => measureMedia(asset, deps, signal),
    save: async (assetId, result: Measured | { failed: string }) => {
      try {
        const body =
          "failed" in result
            ? { failed: result.failed }
            : { analysis: result.analysis, ...(result.sheet && { sheet: packBytes(new Uint8Array(await result.sheet.arrayBuffer())) }) };
        const response = await fetch(`/api/analysis/${encodeURIComponent(assetId)}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        return response.ok;
      } catch {
        return false;
      }
    },
    wanted: () => {
      const ids = new Set<string>();
      for (const clip of everyClip(store.getState().doc)) if (isMediaClip(clip)) ids.add(clip.assetId);
      return [...ids];
    },
    canWork: () => {
      const { playing, exporting } = store.getState();
      return document.visibilityState === "visible" && !playing && !exporting;
    },
    sleep: (ms, signal) =>
      new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, ms);
        signal.addEventListener("abort", done);
      }),
  });
}
