// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Preview } from "@/components/editor/preview";
import { SoundProvider } from "@/components/editor/sound-context";
import { ContextMenuProvider } from "@/components/ui/context-menu";
import type { SoundBus } from "@/lib/audio/sound-bus";
import type { EditorStore } from "@/lib/editor/store";
import { makeStore } from "../editor/fixtures";
import { fakeCtx } from "../render/fake-ctx";
import { act, render } from "../helpers/dom";

vi.mock("@/lib/render/compositor", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/render/compositor")>();
  return { ...actual, drawFrame: vi.fn() };
});

// A pool that plays nothing: only the mix's own volume is looked at here.
const { pool } = vi.hoisted(() => ({
  pool: { sync: () => {}, preload: () => {}, resolveSource: () => null, label: () => "", onChange: () => () => {}, dispose: () => {} },
}));
vi.mock("@/components/editor/media/media-pool", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/editor/media/media-pool")>()),
  createMediaPool: () => pool,
}));

// A hand-run animation-frame queue.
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
  vi.stubGlobal("cancelAnimationFrame", (id: number) => void frames.delete(id));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fakeCtx().ctx as never);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function show(store: EditorStore) {
  const setMaster = vi.fn();
  const bus: SoundBus = { line: () => ({ setGain() {}, setPan() {}, setFx() {}, close() {} }), unlock() {}, setMaster, levels: () => null, close() {} };
  render(
    <EditorProvider store={store}>
      <SoundProvider bus={bus}>
        <ContextMenuProvider>
          <Preview />
        </ContextMenuProvider>
      </SoundProvider>
    </EditorProvider>,
  );
  return setMaster;
}

it("the preview's mix is as loud as the project sets it: 1 until it is set, then each new value as it is made or undone", () => {
  const store = makeStore();
  const setMaster = show(store);
  expect(setMaster).toHaveBeenLastCalledWith(1);
  act(() => void store.getState().edit([{ op: "set_mix", patch: { volume: 0.5 } }], "mix volume"));
  frame();
  expect(setMaster).toHaveBeenLastCalledWith(0.5);
  act(() => void store.getState().undo());
  frame();
  expect(setMaster).toHaveBeenLastCalledWith(1);
});

it("a volume being tried out is heard before it is saved", () => {
  const store = makeStore();
  const setMaster = show(store);
  act(() => void store.getState().setGesture([{ op: "set_mix", patch: { volume: 2 } }], "mix volume"));
  frame();
  expect(setMaster).toHaveBeenLastCalledWith(2);
  act(() => void store.getState().setGesture(null));
  frame();
  expect(setMaster).toHaveBeenLastCalledWith(1);
});
