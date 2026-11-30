// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Inspector } from "@/components/editor/inspector";
import { MediaProvider } from "@/components/editor/media/media-context";
import { MESSAGES } from "@/lib/editor/messages";
import { DEFAULT_TRANSFORM, type MediaClip, type TimelineDoc } from "@/lib/timeline";
import { makeStore, noticesOf, sampleDoc } from "../editor/fixtures";
import { FRAME, wall } from "../editor/follow-scene";
import { act, cleanup, fireEvent, render, screen, waitFor as waitBriefly } from "../helpers/dom";
import { assetView, pretendMediaServices } from "../helpers/media-services";
import { openEverySection } from "../helpers/folds";

// These tests are about what the sections hold, so every section starts open.
beforeEach(openEverySection);

// The pretend video is painted and looked at frame by frame: on a busy machine that takes longer than the second a
// wait allows by itself.
const waitFor = (check: () => void) => waitBriefly(check, { timeout: 15_000 });

// The video the scanner "reads", thirty frames a second: a patterned square crossing a textured wall. held: the
// reading waits there, at a frame of the file, until let go.
let held: { frame: number; wait: Promise<void> } | null = null;
vi.mock("@/components/editor/media/frame-decode", async (original) => ({
  ...(await original<typeof import("@/components/editor/media/frame-decode")>()),
  scanFrames: async (_blob: Blob, from: number, to: number, _side: number, each: (seconds: number, rgba: Uint8ClampedArray, width: number, height: number) => boolean | void) => {
    for (let f = Math.round(from * 30); f < Math.round(to * 30); f++) {
      if (held?.frame === f) await held.wait;
      if (each(f / 30, wall({ x: 30 + f * 3, y: 45 }), FRAME.width, FRAME.height) === false) break;
    }
    return true;
  },
}));
// The camera's check walks every frame of the clip, so it is counted, to see when it runs.
const cameraChecks = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/lib/timeline/camera", async (original) => {
  const real = await original<typeof import("@/lib/timeline/camera")>();
  return { ...real, movedAlike: (...args: Parameters<typeof real.movedAlike>) => (cameraChecks.count++, real.movedAlike(...args)) };
});
function holdAt(frame: number): () => Promise<void> {
  let go!: () => void;
  held = { frame, wait: new Promise<void>((resolve) => (go = resolve)) };
  return () => act(async () => go());
}

afterEach(() => {
  held = null;
  cleanup();
});
const flush = () => act(async () => {});

// The sample project is upright (1080 x 1920); its video clip c1 shows the asset "a".
function show(options: { asset?: Parameters<typeof assetView>[0]; change?: (d: TimelineDoc) => void; canEdit?: boolean; readable?: boolean } = {}) {
  const doc = sampleDoc();
  options.change?.(doc);
  const store = makeStore({ doc, canEdit: options.canEdit ?? true });
  store.getState().select(["c1"]);
  const services = pretendMediaServices([assetView(options.asset)]);
  services.files = { get: async () => (options.readable ? { ok: true as const, blob: new Blob(["x"]) } : { ok: false as const, problem: "missing" as never }), put: async () => {} };
  render(
    <EditorProvider store={store}>
      <MediaProvider services={services}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  return { store, notices: noticesOf(store) };
}
const button = () => screen.queryByRole("button", { name: "Reframe to follow the action" }) as HTMLButtonElement | null;

it("a wide video in an upright project can be reframed, and is told it is wider than the frame", () => {
  show();
  expect(screen.getByRole("heading", { name: "Reframe" })).toBeTruthy();
  expect(screen.getByText(/This video is wider than the frame/)).toBeTruthy();
  expect(button()!.disabled).toBe(false);
});

it("an upright video in a wide project is told it is taller", () => {
  show({ asset: { width: 1080, height: 1920 }, change: (d) => Object.assign(d, { format: "long_16x9", width: 1920, height: 1080 }) });
  expect(screen.getByText(/This video is taller than the frame/)).toBeTruthy();
});

it("a video that already has the frame's shape, or whose size is not known, has no Reframe section", () => {
  show({ asset: { width: 1080, height: 1920 } });
  expect(screen.queryByRole("heading", { name: "Reframe" })).toBeNull();
  cleanup();
  show({ asset: { width: null, height: null } });
  expect(screen.queryByRole("heading", { name: "Reframe" })).toBeNull();
});

it("says why a clip that is turned can't be reframed, and changes nothing", async () => {
  const { store, notices } = show({ change: (d) => void ((d.tracks[0].clips[0] as MediaClip).transform.rotation = 10) });
  fireEvent.click(button()!);
  await flush();
  expect(notices).toEqual([MESSAGES.reframeRefused.turned]);
  expect(store.getState().queue).toEqual([]);
});

it("says why a clip a camera moves can't be reframed, and changes nothing", async () => {
  const { store, notices } = show({
    change: (d) =>
      void d.tracks.splice(1, 0, {
        id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false,
        clips: [{ id: "k1", type: "camera", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM, scale: 1.3 } }],
      }),
  });
  fireEvent.click(button()!);
  await flush();
  expect(notices).toEqual([MESSAGES.reframeRefused.camera]);
  expect(MESSAGES.reframeRefused.camera).toBe("A camera moves this clip, so it can't be reframed yet: the camera would carry it off the action again. Set its Depth to 0, or reframe it with no camera in front.");
  expect(store.getState().queue).toEqual([]);
});

it("looks at what a camera does on each frame only when Reframe is pressed, not each time the section is drawn", async () => {
  const { store, notices } = show({
    change: (d) =>
      void d.tracks.splice(1, 0, {
        id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false,
        clips: [{ id: "k1", type: "camera", start: 0, duration: 30, transform: { ...DEFAULT_TRANSFORM, scale: 1.3 } }],
      }),
  });
  cameraChecks.count = 0;
  // Drawn again on every change to the project, and on every step of a drag.
  act(() => void store.getState().edit([{ op: "update_clip", clipId: "c2", patch: { volume: 0.5 } }], "volume"));
  act(() => store.getState().setGesture([{ op: "update_clip", clipId: "c2", patch: { volume: 0.4 } }]));
  expect(button()!.disabled).toBe(false);
  expect(cameraChecks.count).toBe(0);
  fireEvent.click(button()!);
  await flush();
  expect(notices).toEqual([MESSAGES.reframeRefused.camera]);
  expect(cameraChecks.count).toBe(1);
});

it("says so when the file can't be read", async () => {
  const { store, notices } = show();
  fireEvent.click(button()!);
  await flush();
  expect(notices).toEqual([MESSAGES.reframeUnreadable]);
  expect(store.getState().queue).toEqual([]);
  expect(button()!.disabled).toBe(false);
});

it("says how far it has come, and reframes the clip to follow what moves", async () => {
  const { store, notices } = show({ readable: true });
  const carryOn = holdAt(16); // the clip plays the first second of its file
  fireEvent.click(button()!);
  await flush();
  expect(screen.getByRole("status").textContent).toMatch(/^Looking at the movement: [45]\d%$/);
  expect(button()!.disabled).toBe(true);
  await carryOn();
  await waitFor(() => expect(notices).toEqual([MESSAGES.reframed]));
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["reframe"]);
  expect([screen.queryByRole("status"), button()!.disabled]).toEqual([null, false]);
});

it("Cancel stops it and changes nothing", async () => {
  const { store, notices } = show({ readable: true });
  const carryOn = holdAt(16);
  fireEvent.click(button()!);
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await carryOn();
  await flush();
  expect([store.getState().queue, notices]).toEqual([[], []]);
  expect([screen.queryByRole("status"), button()!.disabled]).toEqual([null, false]);
});

it("is off for someone who can't edit", () => {
  show({ canEdit: false });
  expect(button()!.disabled).toBe(true);
});
