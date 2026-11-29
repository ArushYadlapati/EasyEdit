import type { TimelineDoc } from "@/lib/timeline";
import type { PreviewSheet, PreviewSheetResult } from "./preview-sheet";
import type { EditorStore } from "./store";
import { startThumbnailTrigger } from "./thumbnail-trigger";

// Longer than the dashboard picture's wait, so that one is drawn and gone before the sheet's twelve frames start.
export const PREVIEW_SHEET_DELAY_MS = 6_000;

export type PreviewSheetTriggerDeps = {
  store: EditorStore;
  storedVersion: number | null; // the stored sheet's version when the page loaded; null: none
  // isCurrent turns false once the sheet is stale or the editor is busy; renderPreviewSheet then stops at its next step.
  capture(doc: TimelineDoc, isCurrent: () => boolean): Promise<PreviewSheetResult>;
  upload(version: number, sheet: PreviewSheet): Promise<unknown>;
  onLibraryChange(listener: () => void): () => void;
  delayMs?: number; // PREVIEW_SHEET_DELAY_MS
};

// Draws the project's contact sheet of each saved version once things settle, by the dashboard picture's own rule and
// timer (startThumbnailTrigger): this person may edit, everything is saved, and the editor is not playing, being
// dragged or typed in, or exporting. A sheet is twelve frames, not one, so it also gives up sooner: as soon as a
// change is made here, before that change is even saved, and when the playhead is moved, so the preview never waits
// behind it for a decoder. Given up, the same version is drawn again once things are quiet.
export function startPreviewSheetTrigger(deps: PreviewSheetTriggerDeps): () => void {
  const { store } = deps;
  const settled = () => {
    const { status, queue } = store.getState();
    return status === "saved" && queue.length === 0;
  };
  // The dashboard picture's trigger hands on only the JPEG, so the sheet it belongs to is kept here until it is sent.
  // One capture runs at a time, and its send starts before the next capture can.
  let drawn: PreviewSheet | null = null;
  return startThumbnailTrigger({
    store,
    storedVersion: deps.storedVersion,
    onLibraryChange: deps.onLibraryChange,
    delayMs: deps.delayMs ?? PREVIEW_SHEET_DELAY_MS,
    capture: async (doc, isCurrent) => {
      drawn = null;
      const { playhead } = store.getState();
      const result = await deps.capture(doc, () => isCurrent() && settled() && store.getState().playhead === playhead);
      if (result.kind === "picture") drawn = { jpeg: result.jpeg, plan: result.plan };
      return result;
    },
    upload: async (version, jpeg) => {
      const sheet = drawn;
      drawn = null;
      if (sheet?.jpeg === jpeg) await deps.upload(version, sheet);
    },
  });
}
