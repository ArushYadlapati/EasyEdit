// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Inspector } from "@/components/editor/inspector";
import { MediaProvider, type MediaServices } from "@/components/editor/media/media-context";
import { MESSAGES } from "@/lib/editor/messages";
import { scanJobs } from "@/lib/editor/scan-jobs";
import { DEFAULT_TRANSFORM, type Clip, type Mask, type MediaClip, type TimelineDoc } from "@/lib/timeline";
import { makeStore, noticesOf, video } from "../editor/fixtures";
import { FRAME, share, wall } from "../editor/follow-scene";
import { act, cleanup, fireEvent, render, screen, waitFor as waitBriefly } from "../helpers/dom";
import { docWithCaptions } from "../helpers/docs";
import { assetView, pretendMediaServices } from "../helpers/media-services";
import { openEverySection } from "../helpers/folds";

// These tests are about what the sections hold, so every section starts open.
beforeEach(openEverySection);

// The pretend video is painted and followed frame by frame: on a busy machine that takes longer than the second a
// wait allows by itself.
const waitFor = (check: () => void) => waitBriefly(check, { timeout: 15_000 });

// The video the scanner "reads", thirty frames a second: a patterned square on a textured wall. where: its place at a
// second of the file, or null once it is gone. held: the reading waits there, at a frame of the file, until let go.
let where: (seconds: number) => { x: number; y: number } | null = () => null;
let held: { frame: number; wait: Promise<void> } | null = null;
const scanned: { from: number; to: number; side: number }[] = [];
vi.mock("@/components/editor/media/frame-decode", async (original) => ({
  ...(await original<typeof import("@/components/editor/media/frame-decode")>()),
  scanFrames: async (_blob: Blob, from: number, to: number, side: number, each: (seconds: number, rgba: Uint8ClampedArray, width: number, height: number) => boolean | void) => {
    scanned.push({ from, to, side });
    for (let f = Math.round(from * 30); f < Math.round(to * 30); f++) {
      if (held?.frame === f) await held.wait;
      if (each(f / 30, wall(where(f / 30)), FRAME.width, FRAME.height) === false) break;
    }
    return true;
  },
}));
// Stops the reading at a frame of the file; the reading carries on when what this hands back is called.
function holdAt(frame: number): () => Promise<void> {
  let go!: () => void;
  held = { frame, wait: new Promise<void>((resolve) => (go = resolve)) };
  return () => act(async () => go());
}

afterEach(() => {
  scanned.length = 0;
  held = null;
  cleanup();
});

const MASK: Mask = { shape: "ellipse", x: 0.5, y: 0.5, width: 0.2, height: 0.3, feather: 0.1 };
// The square crosses the wall in a straight line.
const line = (seconds: number) => ({ x: 30 + seconds * 30, y: 30 + seconds * 10 });

// A 16:9 project: the video c1 from frame 0 for three seconds; over it, on an overlay track, `over` if given.
function show(opts: { mask?: Mask | null; over?: Clip; select: string; playhead: number; type?: "video" | "image" }) {
  const d: TimelineDoc = docWithCaptions("long_16x9");
  d.tracks[0].clips = [video("c1", 0, 90, { type: opts.type ?? "video", mask: opts.mask === undefined ? MASK : opts.mask })];
  d.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: opts.over ? [opts.over] : [] });
  const store = makeStore({ doc: d });
  store.getState().select([opts.select]);
  store.getState().seek(opts.playhead);
  const services = pretendMediaServices([assetView({ width: 1920, height: 1080 })]);
  const media: MediaServices = { ...services, files: { get: async () => ({ ok: true, blob: new Blob(["x"]) }), put: async () => {} } };
  render(
    <EditorProvider store={store}>
      <MediaProvider services={media}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  const clip = (id: string) => store.getState().doc.tracks.flatMap((t) => t.clips).find((c) => c.id === id) as MediaClip;
  return { store, clip, notices: noticesOf(store) };
}
const followButton = () => screen.getByRole("button", { name: "Follow what is under it" }) as HTMLButtonElement;

it("a video's mask follows what is under its middle: it says how far it is, and gets maskX and maskY keyframes as one change", async () => {
  where = line;
  const { store, clip, notices } = show({ mask: { ...MASK, ...share(line(2)) }, select: "c1", playhead: 60 });
  expect(screen.getByText(/Put the mask's middle on something at the playhead/)).toBeTruthy();
  const carryOn = holdAt(75);
  fireEvent.click(followButton());
  expect(followButton().disabled).toBe(true);
  await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Following: \d+%$/));
  expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  await carryOn();
  await waitFor(() => expect(notices).toEqual([MESSAGES.maskFollowed]));
  expect([screen.queryByRole("status"), followButton().disabled]).toEqual([null, false]);
  expect(scanned).toEqual([{ from: 0, to: 3, side: 256 }]);
  const { maskX, maskY } = clip("c1").keyframes!;
  expect([maskX![0].at, maskX!.at(-1)!.at]).toEqual([0, 89]);
  expect(Math.abs(maskX!.at(-1)!.value - share(line(89 / 30)).x)).toBeLessThan(0.012);
  expect(Math.abs(maskY!.at(-1)!.value - share(line(89 / 30)).y)).toBeLessThan(0.02);
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["follow mask"]);
  // The Mask X field shows where the middle is at the playhead, and its diamond is keyed.
  expect(screen.getByRole("button", { name: /Mask X keyframe$/ })).toBeTruthy();
});

it("an adjustment layer's mask follows the video under it", async () => {
  where = line;
  const adj = { id: "adj", type: "adjustment", start: 30, duration: 60, transform: { ...DEFAULT_TRANSFORM }, adjust: { blur: 10 }, mask: { ...MASK, ...share(line(2)) } } as Clip;
  const { clip, notices } = show({ mask: null, over: adj, select: "adj", playhead: 60 });
  expect(screen.getByText(/Put the mask's middle on something in the video under it at the playhead/)).toBeTruthy();
  fireEvent.click(followButton());
  await waitFor(() => expect(notices).toEqual([MESSAGES.maskFollowed]));
  expect(scanned).toEqual([{ from: 1, to: 3, side: 256 }]);
  const { maskX } = clip("adj").keyframes!;
  expect([maskX![0].at, maskX!.at(-1)!.at]).toEqual([0, 59]);
  expect(Math.abs(maskX![0].value - share(line(1)).x)).toBeLessThan(0.012);
});

it("Cancel stops it with nothing changed and nothing said", async () => {
  where = line;
  const { store, clip, notices } = show({ mask: { ...MASK, ...share(line(2)) }, select: "c1", playhead: 60 });
  const carryOn = holdAt(70);
  fireEvent.click(followButton());
  await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Following/));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await carryOn();
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect([clip("c1").keyframes, store.getState().queue, notices]).toEqual([undefined, [], []]);
});

it("is offered only for a video's or an adjustment layer's mask once it is on, and waits while another look at the clip runs", async () => {
  show({ mask: null, select: "c1", playhead: 60 });
  expect(screen.queryByRole("button", { name: "Follow what is under it" })).toBeNull();
  cleanup();
  show({ type: "image", select: "c1", playhead: 60 }); // an image holds still, and has Follow of its own for itself
  expect(screen.queryByText(/Put the mask's middle/)).toBeNull();
  cleanup();
  const { store } = show({ select: "c1", playhead: 60 });
  let done!: () => void;
  const stabilizing = act(async () => void scanJobs(store).run("c1", "stabilize", () => new Promise<void>((resolve) => (done = resolve))));
  await waitFor(() => expect(followButton().disabled).toBe(true));
  // The line under the mask is the mask's own: Stabilize says how far it is in its own section.
  const sectionOf = (status: HTMLElement) => status.closest("section")?.getAttribute("data-section");
  expect(screen.getAllByRole("status").map(sectionOf)).toEqual(["stabilize"]);
  await act(async () => done());
  await stabilizing;
  await waitFor(() => expect(followButton().disabled).toBe(false));
});
