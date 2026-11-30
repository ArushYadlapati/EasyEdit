import type { TimelineDoc } from "@/lib/timeline";
import type { PreviewSheet, PreviewSheetResult } from "./preview-sheet";
import type { EditorStore } from "./store";
import { startThumbnailTrigger } from "./thumbnail-trigger";

// Longer than the dashboard picture's wait, so that one is drawn and gone before the sheet's twelve frames start.
export const PREVIEW_SHEET_DELAY_MS = 6_000;
// A sheet whose send did not reach the website is sent again after each of these waits, in turn, and then left: the
// next saved change draws another. An agent waiting for it would otherwise be told it is behind until then.
export const PREVIEW_SHEET_RESEND_MS: readonly number[] = [10_000, 30_000];

// A send that never reached the website or came back unanswered (offline, timed out, a server error), as
// ProjectApi says; a refusal is not sent again.
function unsent(result: unknown): boolean {
  const answer = result as { ok?: unknown; kind?: unknown } | null;
  return typeof answer === "object" && answer !== null && answer.ok === false && answer.kind === "network";
}

export type PreviewSheetTriggerDeps = {
  store: EditorStore;
  storedVersion: number | null; // the stored sheet's version when the page loaded; null: none
  // isCurrent turns false once the sheet is stale or the editor is busy; renderPreviewSheet then stops at its next step.
  capture(doc: TimelineDoc, isCurrent: () => boolean): Promise<PreviewSheetResult>;
  upload(version: number, sheet: PreviewSheet): Promise<unknown>; // ProjectApi's answer; a network failure is sent again
  onLibraryChange(listener: () => void): () => void;
  delayMs?: number; // PREVIEW_SHEET_DELAY_MS
};

// Draws the project's contact sheet of each saved version once things settle, by the dashboard picture's own rule and
// timer (startThumbnailTrigger): this person may edit, everything is saved, and the editor is not playing, being
// dragged or typed in, or exporting. A sheet is twelve frames, not one, so it also gives up sooner: as soon as a
// change is made here, before that change is even saved, and when the playhead is moved, so the preview never waits
// behind it for a decoder. Given up, the same version is drawn again once things are quiet. A sheet whose send fails
// on the way is sent again a little later, unless a newer one is sent first or the editor is left.
export function startPreviewSheetTrigger(deps: PreviewSheetTriggerDeps): () => void {
  const { store } = deps;
  const settled = () => {
    const { status, queue } = store.getState();
    return status === "saved" && queue.length === 0;
  };
  // The dashboard picture's trigger hands on only the JPEG, so the sheet it belongs to is kept here until it is sent.
  // One capture runs at a time, and its send starts before the next capture can.
  let drawn: PreviewSheet | null = null;
  let newest = -1; // the version of the newest sheet sent; an older one is not sent again
  let stopped = false;
  const resends = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number) =>
    new Promise<void>((done) => {
      const timer = setTimeout(() => {
        resends.delete(timer);
        done();
      }, ms);
      resends.add(timer);
    });
  const send = async (version: number, sheet: PreviewSheet) => {
    newest = version;
    for (let tries = 0; ; tries++) {
      const result = await Promise.resolve()
        .then(() => deps.upload(version, sheet))
        .catch((): unknown => ({ ok: false, kind: "network" }));
      if (!unsent(result) || tries >= PREVIEW_SHEET_RESEND_MS.length) return;
      await later(PREVIEW_SHEET_RESEND_MS[tries]);
      if (stopped || newest !== version) return;
    }
  };
  const stop = startThumbnailTrigger({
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
      if (sheet?.jpeg === jpeg) await send(version, sheet);
    },
  });
  return () => {
    stopped = true;
    for (const timer of resends) clearTimeout(timer);
    resends.clear();
    stop();
  };
}
