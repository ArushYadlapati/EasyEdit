import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreviewSheetResult } from "@/lib/editor/preview-sheet";
import { PREVIEW_SHEET_DELAY_MS, PREVIEW_SHEET_RESEND_MS, startPreviewSheetTrigger, type PreviewSheetTriggerDeps } from "@/lib/editor/preview-sheet-trigger";
import type { EditorStore } from "@/lib/editor/store";
import { THUMBNAIL_DELAY_MS } from "@/lib/editor/thumbnail-trigger";
import type { EditorInit } from "@/lib/editor/types";
import type { PreviewSheetPlan } from "@/lib/projects/preview-sheet-plan";
import { makeStore } from "./fixtures";

const JPEG = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
const PLAN: PreviewSheetPlan = { fps: 30, columns: 4, frames: [5, 15, 25, 35], markers: [15] };
const SHEET: PreviewSheetResult = { kind: "picture", jpeg: JPEG, plan: PLAN };

// A capture's answer, or a function called only when the capture runs.
type Answer = PreviewSheetResult | (() => Promise<PreviewSheetResult>);

let store: EditorStore;
const stops: (() => void)[] = []; // every trigger a test started, stopped after it

function setup({ storedVersion = 5, init = {}, results = [] }: { storedVersion?: number | null; init?: Partial<EditorInit>; results?: Answer[] } = {}) {
  vi.useFakeTimers();
  store = makeStore({ version: 5, ...init });
  const capture = vi.fn<PreviewSheetTriggerDeps["capture"]>(() => {
    const next = results.shift() ?? SHEET;
    return typeof next === "function" ? next() : Promise.resolve(next);
  });
  const upload = vi.fn<PreviewSheetTriggerDeps["upload"]>(async () => ({ ok: true, saved: true }));
  const listeners = new Set<() => void>();
  const stop = startPreviewSheetTrigger({
    store,
    storedVersion,
    capture,
    upload,
    onLibraryChange: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  });
  stops.push(stop);
  return { capture, upload, changed: () => [...listeners].forEach((listener) => listener()), stop };
}

const saved = (v: number) => store.getState().replaceServer(store.getState().server.doc, v);
const flush = () => vi.advanceTimersByTimeAsync(0);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  vi.useRealTimers();
});

describe("startPreviewSheetTrigger", () => {
  it("draws the saved version six seconds after a save, after the dashboard picture, and sends the sheet with its plan", async () => {
    expect(PREVIEW_SHEET_DELAY_MS).toBe(6_000);
    expect(PREVIEW_SHEET_DELAY_MS).toBeGreaterThan(THUMBNAIL_DELAY_MS);
    const { capture, upload } = setup();
    saved(6);
    await wait(5_999);
    expect(capture).not.toHaveBeenCalled();
    await wait(1);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][0]).toBe(store.getState().server.doc);
    await flush();
    expect(upload.mock.calls).toEqual([[6, { jpeg: JPEG, plan: PLAN }]]);
  });

  it("a burst of saves is one sheet, of the last one", async () => {
    const { capture, upload } = setup();
    saved(6);
    await wait(3_000);
    saved(7);
    await wait(3_000);
    saved(8);
    await wait(5_999);
    expect(capture).not.toHaveBeenCalled();
    await wait(1);
    await flush();
    expect(upload.mock.calls.map(([version]) => version)).toEqual([8]);
  });

  it("on open, draws when the stored sheet is missing or older, and not when it is this version's", async () => {
    const missing = setup({ storedVersion: null });
    await wait(6_000);
    await flush();
    expect(missing.upload.mock.calls.map(([version]) => version)).toEqual([5]);
    missing.stop();

    const older = setup({ storedVersion: 4 });
    await wait(6_000);
    await flush();
    expect(older.upload.mock.calls.map(([version]) => version)).toEqual([5]);
    older.stop();

    const current = setup({ storedVersion: 5 });
    await wait(60_000);
    expect(current.capture).not.toHaveBeenCalled();
  });

  it("a viewer's tab draws nothing", async () => {
    const { capture } = setup({ storedVersion: null, init: { canEdit: false } });
    await wait(60_000);
    expect(capture).not.toHaveBeenCalled();
  });

  it("never starts while playing, dragging, typing in place or exporting, and starts once that ends", async () => {
    const { capture } = setup();
    saved(6);
    store.getState().play();
    await wait(60_000);
    expect(capture).not.toHaveBeenCalled();
    store.getState().pause();
    store.getState().setExporting(true);
    await wait(60_000);
    expect(capture).not.toHaveBeenCalled();
    store.getState().setExporting(false);
    await wait(5_999);
    expect(capture).not.toHaveBeenCalled();
    await wait(1);
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it("gives up as soon as a change is made here, before it is even saved, and draws the new version once it is", async () => {
    const first = deferred<PreviewSheetResult>();
    const { capture, upload } = setup({ results: [() => first.promise] });
    saved(6);
    await wait(6_000);
    const isCurrent = capture.mock.calls[0][1];
    expect(isCurrent()).toBe(true);
    // A change waiting to be saved: the project on screen is already newer than the one being drawn.
    store.getState().edit([{ op: "update_clip", clipId: "x1", patch: { text: "newer" } }], "Edit text");
    expect(store.getState().queue).toHaveLength(1);
    expect(isCurrent()).toBe(false);
    first.resolve({ kind: "stopped" });
    await flush();
    expect(upload).not.toHaveBeenCalled();
    // The save lands as version 7.
    const { queue } = store.getState();
    store.getState().ack(queue[0].id, 7, queue[0].inverse);
    await wait(6_000);
    await flush();
    expect(capture).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls.map(([version]) => version)).toEqual([7]);
  });

  it("gives up when playing, an export or a drag starts, and when the playhead is moved", async () => {
    for (const disturb of [
      () => store.getState().play(),
      () => store.getState().setExporting(true),
      () => void store.getState().setGesture([{ op: "update_clip", clipId: "x1", patch: { start: 3 } }]),
      () => store.getState().seek(40),
    ]) {
      const first = deferred<PreviewSheetResult>();
      const { capture, stop } = setup({ results: [() => first.promise] });
      saved(6);
      await wait(6_000);
      const isCurrent = capture.mock.calls[0][1];
      expect(isCurrent()).toBe(true);
      disturb();
      expect(isCurrent()).toBe(false);
      stop();
    }
  });

  it("a sheet stopped by a moved playhead is drawn again six seconds later, for the same version", async () => {
    const first = deferred<PreviewSheetResult>();
    const { capture, upload } = setup({ results: [() => first.promise] });
    saved(6);
    await wait(6_000);
    store.getState().seek(40);
    first.resolve({ kind: "stopped" });
    await flush();
    expect(upload).not.toHaveBeenCalled();
    await wait(6_000);
    await flush();
    expect(capture).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls).toEqual([[6, { jpeg: JPEG, plan: PLAN }]]);
  });

  it("a sheet finished just as a newer save lands is dropped, and the newer version is drawn", async () => {
    const first = deferred<PreviewSheetResult>();
    const { upload } = setup({ results: [() => first.promise] });
    saved(6);
    await wait(6_000);
    saved(7);
    first.resolve(SHEET);
    await flush();
    expect(upload).not.toHaveBeenCalled();
    await wait(6_000);
    await flush();
    expect(upload.mock.calls.map(([version]) => version)).toEqual([7]);
  });

  it("waits for the library when media is not ready, then draws", async () => {
    const { capture, upload, changed } = setup({ results: [{ kind: "wait" }] });
    saved(6);
    await wait(6_000);
    await flush();
    expect(upload).not.toHaveBeenCalled();
    await wait(60_000);
    expect(capture).toHaveBeenCalledTimes(1);
    changed();
    await wait(0);
    await flush();
    expect(capture).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls.map(([version]) => version)).toEqual([6]);
  });

  it("a skipped sheet is not tried again until the next save", async () => {
    const { capture, upload } = setup({ results: [{ kind: "skip" }] });
    saved(6);
    await wait(60_000);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(upload).not.toHaveBeenCalled();
    saved(7);
    await wait(60_000);
    expect(capture).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls.map(([version]) => version)).toEqual([7]);
  });

  it("a send that does not get through is sent again 10 and then 30 seconds later, the same sheet, without drawing it again", async () => {
    expect(PREVIEW_SHEET_RESEND_MS).toEqual([10_000, 30_000]);
    for (const failure of [() => Promise.resolve({ ok: false, kind: "network" }), () => Promise.reject(new Error("offline"))]) {
      const { capture, upload, stop } = setup();
      upload.mockImplementation(failure);
      saved(6);
      await wait(6_000);
      await flush();
      expect(upload).toHaveBeenCalledTimes(1);
      await wait(9_999);
      expect(upload).toHaveBeenCalledTimes(1);
      await wait(1);
      expect(upload).toHaveBeenCalledTimes(2);
      await wait(30_000);
      expect(upload).toHaveBeenCalledTimes(3);
      await wait(10 * 60_000);
      expect(upload).toHaveBeenCalledTimes(3);
      expect(upload.mock.calls.every((call) => call[0] === 6 && call[1].jpeg === JPEG && call[1].plan === PLAN)).toBe(true);
      expect(capture).toHaveBeenCalledTimes(1);
      stop();
    }
  });

  it("a send that gets through, or one the website refuses, is not sent again", async () => {
    for (const answer of [{ ok: true, saved: false }, { ok: false, kind: "forbidden" }, { ok: false, kind: "not-found" }, { ok: false, kind: "op", code: "INVALID", message: "" }]) {
      const { upload, stop } = setup();
      upload.mockResolvedValue(answer);
      saved(6);
      await wait(6_000);
      await flush();
      await wait(10 * 60_000);
      expect(upload, JSON.stringify(answer)).toHaveBeenCalledTimes(1);
      stop();
    }
  });

  it("a sheet waiting to be sent again is dropped once a newer one is sent, and when the editor is left", async () => {
    const newer = setup();
    newer.upload.mockResolvedValueOnce({ ok: false, kind: "network" });
    saved(6);
    await wait(6_000);
    await flush();
    saved(7);
    await wait(6_000);
    await flush();
    await wait(10 * 60_000);
    expect(newer.upload.mock.calls.map(([version]) => version)).toEqual([6, 7]);
    newer.stop();

    const left = setup();
    left.upload.mockResolvedValue({ ok: false, kind: "network" });
    saved(6);
    await wait(6_000);
    await flush();
    left.stop();
    await wait(10 * 60_000);
    expect(left.upload).toHaveBeenCalledTimes(1);
  });

  it("leaving stops it: nothing is drawn or sent afterwards", async () => {
    const first = deferred<PreviewSheetResult>();
    const { capture, upload, stop } = setup({ results: [() => first.promise] });
    saved(6);
    await wait(6_000);
    stop();
    expect(capture.mock.calls[0][1]()).toBe(false);
    first.resolve(SHEET);
    await flush();
    await wait(60_000);
    expect(upload).not.toHaveBeenCalled();
    expect(capture).toHaveBeenCalledTimes(1);
  });
});
