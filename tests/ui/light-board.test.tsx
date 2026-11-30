// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Preview } from "@/components/editor/preview";
import { ContextMenuProvider } from "@/components/ui/context-menu";
import { DEFAULT_PREFS, createSettingsStore } from "@/lib/editor/settings";
import { findClip, viewDoc, type EditorStore } from "@/lib/editor/store";
import { drawFrame } from "@/lib/render/compositor";
import { applyOps, newLightClip, prepareOps, type LightClip, type LightKind, type TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { fakeCtx } from "../render/fake-ctx";
import { act, fireEvent, render, screen } from "../helpers/dom";
import { rect } from "../helpers/layout";

// A light on the preview's board: a flare and rays have a box round their source to press, drag, size and turn; a
// light that fills the frame has nothing there to take hold of.

vi.mock("@/lib/render/compositor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/render/compositor")>();
  return { ...actual, drawFrame: vi.fn() };
});

// A pool that plays nothing and knows no picture, so the video is the frame-sized placeholder.
const { pool } = vi.hoisted(() => ({
  pool: { sync: () => {}, preload: () => {}, resolveSource: () => null, label: () => "", onChange: () => () => {}, dispose: () => {} },
}));
vi.mock("@/components/editor/media/media-pool", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/editor/media/media-pool")>()),
  createMediaPool: () => pool,
}));

// Where the browser would put things: the pane and the board's content at (200, 40), 572 × 992, and the canvas the
// 540 × 960 picture of the 1080 × 1920 frame, 16 px inside. So a frame point (x, y) is at client (x / 2 + 216,
// y / 2 + 56) and at overlay (x / 2 + 16, y / 2 + 16).
let frames: Map<number, FrameRequestCallback>;
let lastId: number;

function frame() {
  const due = [...frames.values()];
  frames.clear();
  act(() => {
    for (const cb of due) cb(0);
  });
}

beforeEach(() => {
  frames = new Map();
  lastId = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(++lastId, cb);
    return lastId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.delete(id);
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-board") ? 572 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-board") ? 992 : 0;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this instanceof HTMLCanvasElement) return rect(216, 56, 540, 960);
    if (this.hasAttribute("data-board") || this.hasAttribute("data-canvas-overlay") || this.querySelector(":scope > [data-frame]")) return rect(200, 40, 572, 992);
    return rect(0, 0, 0, 0);
  });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fakeCtx().ctx as never);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(drawFrame).mockClear();
});

// The sample project with an overlay track o1 over its video track, and a light l1 on it for the first two seconds.
function lit(kind: LightKind): TimelineDoc {
  const clip = { id: "l1", ...newLightClip(kind, { start: 0, duration: 60, seed: 3 }) };
  return applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, { op: "add_clip", trackId: "o1", clip }])).doc;
}

function show(kind: LightKind, selected: string[] = []) {
  const store: EditorStore = makeStore({ doc: lit(kind) });
  store.getState().seek(10);
  store.getState().select(selected);
  const settings = createSettingsStore({ prefs: { ...DEFAULT_PREFS, boardZoom: "fill" } }, { prefs: vi.fn(), keymap: vi.fn() });
  render(
    <EditorProvider store={store} settings={settings}>
      <ContextMenuProvider>
        <Preview />
      </ContextMenuProvider>
    </EditorProvider>,
  );
  return { st: () => store.getState(), light: () => findClip(viewDoc(store.getState()), "l1")!.clip as LightClip };
}

const overlay = () => document.querySelector<HTMLElement>("[data-canvas-overlay]")!;
const outlines = () => [...overlay().querySelectorAll("polygon")].map((p) => p.getAttribute("points"));
const handle = (grip: string) => document.querySelector<HTMLElement>(`[data-canvas-handle="${grip}"]`)!;
const looks = () => [...document.querySelectorAll<HTMLElement>("[data-canvas-handle]")].map((h) => [h.dataset.canvasHandle, h.getAttribute("data-look")]).sort();
const at = (x: number, y: number, mods: object = {}) => ({ clientX: x, clientY: y, button: 0, pointerId: 1, ...mods });
const press = (x: number, y: number) => fireEvent.pointerDown(overlay(), at(x, y));
const move = (x: number, y: number, mods: object = {}) => fireEvent.pointerMove(overlay(), at(x, y, mods));
const release = (x: number, y: number, mods: object = {}) => fireEvent.pointerUp(overlay(), at(x, y, mods));

// A flare starts with its source at 0.28, 0.3 of the frame: (302.4, 576), which is client (367.2, 344). Its box is
// 216 frame pixels a side, 108 on screen.
const SOURCE = [367.2, 344] as const;
const RESIZE = [["e", "resize"], ["n", "resize"], ["ne", "resize"], ["nw", "resize"], ["rotate", null], ["s", "resize"], ["se", "resize"], ["sw", "resize"], ["w", "resize"]];

it("a selected flare is outlined round its source, with the eight handles and the rotate handle", () => {
  show("flare", ["l1"]);
  expect(outlines()).toEqual(["113.2,250 221.2,250 221.2,358 113.2,358"]);
  expect(looks()).toEqual(RESIZE);
});

it("its handles never turn into crop marks: not with Ctrl held, not with the Crop tool", () => {
  const { st } = show("flare", ["l1"]);
  fireEvent.pointerMove(overlay(), { clientX: SOURCE[0], clientY: SOURCE[1], pointerId: 1 });
  fireEvent.keyDown(window, { key: "Control", ctrlKey: true });
  expect(looks()).toEqual(RESIZE);
  fireEvent.keyUp(window, { key: "Control" });
  act(() => void st().setTool("crop"));
  expect(looks()).toEqual(RESIZE);
});

it("a press on the box picks the flare over the video under it, and a drag moves its source as one change", () => {
  const { st, light } = show("flare");
  act(() => st().setSnapping(false));
  press(...SOURCE);
  expect(st().selection.clipIds).toEqual(["l1"]);
  move(SOURCE[0] + 54, SOURCE[1] + 96);
  frame();
  expect(light().transform).toMatchObject({ x: 0.38, y: 0.4 });
  expect(st().queue).toEqual([]);
  release(SOURCE[0] + 54, SOURCE[1] + 96);
  expect(st().queue.map((edit) => [edit.label, edit.ops])).toEqual([["position change", [{ op: "update_clip", clipId: "l1", patch: { transform: { x: 0.38, y: 0.4 } } }]]]);
  act(() => st().undo());
  expect(light().transform).toMatchObject({ x: 0.28, y: 0.3 });
});

it("a press just outside the box picks the video instead", () => {
  const { st } = show("flare");
  press(SOURCE[0] + 54 + 10, SOURCE[1]);
  expect(st().selection.clipIds).toEqual(["c1"]);
});

it("a corner handle sizes the flare about its source, and Ctrl on it still sizes", () => {
  const { st, light } = show("flare", ["l1"]);
  fireEvent.pointerDown(handle("se"), at(SOURCE[0] + 54, SOURCE[1] + 54));
  move(SOURCE[0] + 108, SOURCE[1] + 108);
  frame();
  release(SOURCE[0] + 108, SOURCE[1] + 108);
  expect(st().queue.map((edit) => [edit.label, edit.ops])).toEqual([["size change", [{ op: "update_clip", clipId: "l1", patch: { transform: { scale: 2 } } }]]]);
  expect(light().transform).toMatchObject({ x: 0.28, y: 0.3, scale: 2 });
  // The box is now twice as large, about the same source.
  frame();
  expect(outlines()).toEqual(["59.2,196 275.2,196 275.2,412 59.2,412"]);
  fireEvent.pointerDown(handle("se"), at(SOURCE[0] + 108, SOURCE[1] + 108, { ctrlKey: true }));
  move(SOURCE[0] + 54, SOURCE[1] + 54, { ctrlKey: true });
  frame();
  // Nothing says a crop is under way: no uncut box behind it, no crop marks.
  expect(overlay().querySelector("[data-crop-full]")).toBeNull();
  expect(looks()).toEqual(RESIZE);
  release(SOURCE[0] + 54, SOURCE[1] + 54, { ctrlKey: true });
  expect(st().queue.map((edit) => edit.label)).toEqual(["size change", "size change"]);
  expect(light().transform).toMatchObject({ scale: 1 });
  expect(light().transform.crop).toBeUndefined();
});

it("rays have a box at their source too, just under the top of the frame", () => {
  // 0.5, 0.08 of the frame is (540, 153.6): overlay (286, 92.8).
  show("rays", ["l1"]);
  expect(outlines()).toEqual(["232,38.8 340,38.8 340,146.8 232,146.8"]);
});

it("a light that fills the frame has no box: a press goes to the video under it, and selected it shows no outline or handles", () => {
  const { st } = show("snow");
  press(486, 300);
  expect(st().selection.clipIds).toEqual(["c1"]);
  release(486, 300);
  act(() => st().select(["l1"]));
  expect(outlines()).toEqual([]);
  expect(looks()).toEqual([]);
});

it("a right-click on the box opens the light's menu, which has no Crop", () => {
  show("flare");
  fireEvent.contextMenu(overlay(), { clientX: SOURCE[0], clientY: SOURCE[1], button: 2 });
  expect(screen.getByRole("menu", { name: "Clip actions" })).toBeTruthy();
  // Each item's words without its key hint.
  const labels = screen.getAllByRole("menuitem").map((item) => {
    const copy = item.cloneNode(true) as HTMLElement;
    copy.querySelector("[data-shortcut]")?.remove();
    return copy.textContent;
  });
  expect(labels).toEqual(["Cut", "Copy", "Duplicate", "Split at the playhead", "Add impact here", "Add whoosh here", "Add riser here", "Nest", "Delete"]);
});
