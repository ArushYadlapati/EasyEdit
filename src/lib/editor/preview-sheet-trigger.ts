import type { TimelineDoc } from "@/lib/timeline";
import type { PreviewSheet, PreviewSheetResult } from "./preview-sheet";
import type { EditorStore } from "./store";
import { startThumbnailTrigger } from "./thumbnail-trigger";

// Longer than the dashboard picture's wait, so that one is drawn and gone before the sheet's twelve frames start.
export const PREVIEW_SHEET_DELAY_MS = 6_000;
// A version this tab did not save itself (an agent's, a teammate's, or one from this person's other tab) is heard by
// every editor tab showing the project, each at its own check for changes. Each of them waits up to this much longer,
// at random, and then asks the website which version its sheet shows, so the tab that drew first is mostly seen and
// the rest draw and send nothing. Kept small: the connector tells an agent a sheet comes within SHEET_COMES_SECONDS.
export const PREVIEW_SHEET_SPREAD_MS = 3_000;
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
  // Which version the website's stored sheet shows now; null: none, or no answer. Asked only before drawing a version
  // this tab did not save itself.
  storedNow(): Promise<number | null>;
  onLibraryChange(listener: () => void): () => void;
  delayMs?: number; // PREVIEW_SHEET_DELAY_MS
  random?: () => number; // Math.random: how far into PREVIEW_SHEET_SPREAD_MS this tab asks
};

// Draws the project's contact sheet of each saved version once things settle, by the dashboard picture's own rule and
// timer (startThumbnailTrigger): this person may edit, everything is saved, and the editor is not playing, being
// dragged or typed in, or exporting. A sheet is twelve frames, not one, so it also gives up sooner: as soon as a
// change is made here, before that change is even saved, and when the playhead is moved, so the preview never waits
// behind it for a decoder. Given up, the same version is drawn again once things are quiet. A sheet whose send fails
// on the way is sent again a little later, unless a newer one is sent first or the editor is left. A version saved
// here is drawn at once; one heard of from elsewhere is drawn only if, a moment later, the website has no sheet of it.
export function startPreviewSheetTrigger(deps: PreviewSheetTriggerDeps): () => void {
  const { store } = deps;
  const random = deps.random ?? Math.random;
  const settled = () => {
    const { status, queue } = store.getState();
    return status === "saved" && queue.length === 0;
  };
  // This tab's own edits by id, so a version it saved itself is told from one it heard of: the log names the edit
  // that made each version, and an edit made in another tab, even by this person, has another id.
  const mine = new Set<string>();
  const note = (queue: readonly { id: string }[]) => queue.forEach((edit) => mine.add(edit.id));
  note(store.getState().queue);
  const stopNoting = store.subscribe((state, before) => {
    if (state.queue !== before.queue) note(state.queue);
  });
  const savedHere = (version: number) => {
    const id = store.getState().activity.find((entry) => entry.version === version)?.requestId;
    return typeof id === "string" && mine.has(id);
  };
  // The dashboard picture's trigger hands on only the JPEG, so the sheet it belongs to is kept here until it is sent.
  // One capture runs at a time, and its send starts before the next capture can.
  let drawn: PreviewSheet | null = null;
  let newest = -1; // the version of the newest sheet sent; an older one is not sent again
  let stopped = false;
  const waits = new Set<ReturnType<typeof setTimeout>>(); // a resend's, or the spread before asking; cleared on leaving
  const later = (ms: number) =>
    new Promise<void>((done) => {
      const timer = setTimeout(() => {
        waits.delete(timer);
        done();
      }, ms);
      waits.add(timer);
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
    capture: async (doc, isCurrent, version): Promise<PreviewSheetResult> => {
      drawn = null;
      // Heard of from elsewhere: another tab showing the project may have drawn it already. Given up while waiting,
      // the same version is waited for and asked about again once things are quiet; no answer, it is drawn.
      if (!savedHere(version)) {
        const pause = PREVIEW_SHEET_SPREAD_MS * random();
        if (pause > 0) await later(pause);
        if (!isCurrent() || !settled()) return { kind: "stopped" };
        const stored = await Promise.resolve()
          .then(() => deps.storedNow())
          .catch(() => null);
        if (!isCurrent() || !settled()) return { kind: "stopped" };
        if (stored !== null && stored >= version) return { kind: "skip" };
      }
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
    for (const timer of waits) clearTimeout(timer);
    waits.clear();
    stopNoting();
    stop();
  };
}
