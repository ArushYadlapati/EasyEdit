// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Preview } from "@/components/editor/preview";
import { ContextMenuProvider } from "@/components/ui/context-menu";
import { boardPlace } from "@/lib/editor/camera";
import { DEFAULT_PREFS, createSettingsStore } from "@/lib/editor/settings";
import { findClip, viewDoc, type EditorStore } from "@/lib/editor/store";
import { drawFrame } from "@/lib/render/compositor";
import { DEFAULT_TRANSFORM, applyOps, prepareOps, type Clip, type TimelineDoc, type Transform } from "@/lib/timeline";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { fakeCtx } from "../render/fake-ctx";
import { act, fireEvent, render } from "../helpers/dom";
import { rect } from "../helpers/layout";

// The preview's board under a camera: a selected clip is outlined where the camera draws it, a press picks what is seen
// there, a drag moves it as far as the pointer goes, and typing in place opens over the moved text.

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

// The sample project with a camera k1 on an overlay track o1 in front of the video and the text (but behind the
// captions), zoomed in to twice as close and looking at the middle: v1 [c1, c2], t1 [x1, x2], o1 [k1 0-60], cap, a1.
// The text x1 is made small and put at a quarter of the frame across and down, so the camera moves it.
function filmed(move: Partial<Transform> = { scale: 2 }): TimelineDoc {
  const cam = { id: "k1", type: "camera", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM, ...move } } as Clip;
  return applyOps(sampleDoc(), prepareOps([
    { op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 2 },
    { op: "add_clip", trackId: "o1", clip: cam },
    { op: "update_clip", clipId: "x1", patch: { transform: { x: 0.25, y: 0.25 } } },
  ])).doc;
}

function show(selected: string[] = [], doc = filmed()) {
  const store: EditorStore = makeStore({ doc });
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
  return { st: () => store.getState(), clip: (id: string) => findClip(viewDoc(store.getState()), id)!.clip };
}

const overlay = () => document.querySelector<HTMLElement>("[data-canvas-overlay]")!;
const outlines = () => [...overlay().querySelectorAll("polygon")].map((p) => p.getAttribute("points"));
const at = (x: number, y: number) => ({ clientX: x, clientY: y, button: 0, pointerId: 1 });
const press = (x: number, y: number) => fireEvent.pointerDown(overlay(), at(x, y));
const move = (x: number, y: number) => fireEvent.pointerMove(overlay(), at(x, y));
const release = (x: number, y: number) => fireEvent.pointerUp(overlay(), at(x, y));
// A frame point on screen.
const client = (x: number, y: number) => [x / 2 + 216, y / 2 + 56] as const;

it("a selected video under the camera is outlined twice as large about the middle, as it is drawn", () => {
  show(["c1"]);
  // The frame-sized placeholder, 1080 × 1920 drawn 2160 × 3840 about (540, 960): overlay −254 to 826 across, −464 to
  // 1456 down.
  expect(outlines()).toEqual(["-254,-464 826,-464 826,1456 -254,1456"]);
});

it("with the camera at rest, the same video is outlined round the frame, as with none", () => {
  show(["c1"], filmed({}));
  expect(outlines()).toEqual(["16,16 556,16 556,976 16,976"]);
});

it("a press where the camera draws the text picks it; where the text would be with no camera picks the video", () => {
  const { st } = show();
  // x1 at (270, 480) of the frame is drawn at (0, 0), its corner, under the zoom: (540 + 2 × (270 − 540), ...).
  press(...client(0 + 10, 0 + 10));
  expect(st().selection.clipIds).toEqual(["x1"]);
  release(...client(10, 10));
  act(() => st().select([]));
  press(...client(270, 480));
  expect(st().selection.clipIds).not.toContain("x1");
});

it("a drag moves the text as far as the pointer goes on screen: half as far on its own, under the zoom", () => {
  const { st, clip } = show(["x1"]);
  act(() => st().setSnapping(false));
  // 54 screen px across is 108 frame px drawn, 54 of the text's own under a zoom of 2: 0.05 of the frame.
  press(...client(0, 0));
  move(...client(108, 0));
  frame();
  release(...client(108, 0));
  expect(st().queue.map((edit) => [edit.label, edit.ops])).toEqual([["position change", [{ op: "update_clip", clipId: "x1", patch: { transform: { x: 0.3 } } }]]]);
  expect(clip("x1").transform).toMatchObject({ x: 0.3, y: 0.25 });
});

it("typing in place opens over the text where the camera draws it, at the size it is drawn", () => {
  const { st } = show(["x1"]);
  act(() => st().setTextEdit("x1"));
  const box = document.querySelector<HTMLTextAreaElement>("[data-canvas-text-editor]")!;
  // Drawn at (0, 0) of the frame: overlay (16, 16). Its 64 px font, drawn twice as large, is 64 on screen.
  expect([box.style.left, box.style.top, box.style.fontSize]).toEqual(["16px", "16px", "64px"]);
});

it("the Text tool's click adds text whose middle is drawn where the click was, under the camera", () => {
  const { st } = show();
  act(() => st().setTool("text"));
  press(...client(200, 1500));
  release(...client(200, 1500));
  const added = st().doc.tracks.flatMap((t) => t.clips).find((c) => c.type === "text" && c.id !== "x1" && c.id !== "x2")!;
  const place = boardPlace(st().doc, added, 10);
  expect(place.x * 1080).toBeCloseTo(200, 0);
  expect(place.y * 1920).toBeCloseTo(1500, 0);
  // Its own place is halfway to the middle: the camera draws it twice as far out.
  expect(added.transform).toMatchObject({ x: 0.3426, y: 0.6406 });
  expect(st().queue.map((edit) => edit.label)).toEqual(["add text"]);
});

it("a shape drawn with the Shape tool under the camera is drawn on the drag, its own size the drag's over the zoom", () => {
  const { st } = show();
  act(() => {
    st().setSnapping(false);
    st().setTool("shape");
  });
  press(...client(300, 600));
  move(...client(500, 800));
  move(...client(700, 1000));
  release(...client(700, 1000));
  const shape = st().doc.tracks.flatMap((t) => t.clips).find((c) => c.type === "shape")!;
  // A new Shapes track goes in under the text, so the camera in front of the text moves it.
  expect(st().doc.tracks.map((t) => t.kind)).toEqual(["video", "shape", "text", "overlay", "caption", "audio"]);
  const place = boardPlace(st().doc, shape, 10);
  expect([place.x * 1080, place.y * 1920]).toEqual([expect.closeTo(500, 0), expect.closeTo(800, 0)]);
  expect(shape).toMatchObject({ width: 200, height: 200, transform: { scale: 1, rotation: 0 } });
  expect(place.scale).toBe(2);
});
