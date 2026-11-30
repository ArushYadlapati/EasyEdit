// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Inspector } from "@/components/editor/inspector";
import { MediaProvider, type MediaServices } from "@/components/editor/media/media-context";
import { MESSAGES } from "@/lib/editor/messages";
import { DEFAULT_TRANSFORM, type TimelineDoc } from "@/lib/timeline";
import { makeStore, noticesOf, text, video } from "../editor/fixtures";
import { FRAME, plateFrame, share, wall } from "../editor/follow-scene";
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
// Painted in place of the wall and its square, when there is one, at the size the reading asks for.
let picture: ((seconds: number, side: number) => { rgba: Uint8ClampedArray; width: number; height: number }) | null = null;
let held: { frame: number; wait: Promise<void> } | null = null;
const scanned: { from: number; to: number; side: number }[] = [];
vi.mock("@/components/editor/media/frame-decode", async (original) => ({
  ...(await original<typeof import("@/components/editor/media/frame-decode")>()),
  scanFrames: async (_blob: Blob, from: number, to: number, side: number, each: (seconds: number, rgba: Uint8ClampedArray, width: number, height: number) => boolean | void) => {
    scanned.push({ from, to, side });
    for (let f = Math.round(from * 30); f < Math.round(to * 30); f++) {
      if (held?.frame === f) await held.wait;
      const shown = picture ? picture(f / 30, side) : { rgba: wall(where(f / 30)), ...FRAME };
      if (each(f / 30, shown.rgba, shown.width, shown.height) === false) break;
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
const flush = () => act(async () => {});

afterEach(() => {
  scanned.length = 0;
  held = null;
  picture = null;
  cleanup();
});

// A 16:9 project: the video c1 from frame 0 for ten seconds, and the title x1 on it from 1 s to 3 s.
function doc(at: { x: number; y: number }, words = "hi"): TimelineDoc {
  const d = docWithCaptions("long_16x9");
  d.tracks[0].clips = [video("c1", 0, 300)];
  d.tracks[1].clips = [text("x1", 30, 60, { text: words, transform: { ...DEFAULT_TRANSFORM, ...at } })];
  return d;
}
function show(at: { x: number; y: number }, playhead: number, opts: { canEdit?: boolean; readable?: boolean; words?: string } = {}) {
  const store = makeStore({ doc: doc(at, opts.words), canEdit: opts.canEdit ?? true });
  store.getState().select(["x1"]);
  store.getState().seek(playhead);
  const services = pretendMediaServices([assetView({ width: 1920, height: 1080 })]);
  const media: MediaServices = { ...services, files: { get: async () => (opts.readable === false ? { ok: false, problem: "missing" as never } : { ok: true, blob: new Blob(["x"]) }), put: async () => {} } };
  render(
    <EditorProvider store={store}>
      <MediaProvider services={media}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  const keys = () => (store.getState().doc.tracks[1].clips[0] as { keyframes?: Partial<Record<"x" | "y" | "scale" | "rotation", { at: number; value: number }[]>> }).keyframes;
  return { store, notices: noticesOf(store), keys };
}
const followButton = () => screen.getByRole("button", { name: "Follow what is under it" }) as HTMLButtonElement;

it("Follow gives the clip keyframes that keep it on what was under it, forward and backward from the playhead", async () => {
  // The square crosses the wall in a straight line: 1.5 small pixels a frame across, half a pixel down.
  where = (seconds) => ({ x: 20 + seconds * 30 * 1.5, y: 30 + seconds * 30 * 0.5 });
  const playhead = 60; // two seconds in, the middle of the title
  const { store, notices, keys } = show(share(where(2)!), playhead);
  fireEvent.click(followButton());
  // While it runs it says how far it is, and its button waits.
  expect(screen.getByRole("status").textContent).toBe("Reading the video…");
  expect(followButton().disabled).toBe(true);
  await waitFor(() => expect(notices).toEqual([MESSAGES.followed]));
  expect([screen.queryByRole("status"), followButton().disabled]).toEqual([null, false]);
  expect(scanned).toEqual([{ from: 1, to: 3, side: 256 }]); // the part of the file the title is over
  const { x, y } = keys()!;
  // Far fewer keyframes than the sixty frames followed, though the pretend video moves a whole pixel at a time.
  expect(x!.length).toBeLessThanOrEqual(30);
  expect([x![0].at, x!.at(-1)!.at]).toEqual([0, 59]);
  // At the title's first frame the square is where it was at one second, and at its last where it is at 2.97 s.
  const first = share(where(1)!);
  const last = share(where(1 + 59 / 30)!);
  expect(Math.abs(x![0].value - first.x)).toBeLessThan(0.012);
  expect(Math.abs(y![0].value - first.y)).toBeLessThan(0.02);
  expect(Math.abs(x!.at(-1)!.value - last.x)).toBeLessThan(0.012);
  expect(Math.abs(y!.at(-1)!.value - last.y)).toBeLessThan(0.02);
  expect(store.getState().queue.filter((e) => e.label === "follow")).toHaveLength(1);
  store.getState().undo();
  expect(keys()?.x ?? []).toEqual([]);
});

it("follows for as long as the thing is there, and says where it lost it", async () => {
  // Gone from 2.5 s on.
  where = (seconds) => (seconds < 2.5 ? { x: 40 + seconds * 20, y: 45 } : null);
  const { notices, keys } = show(share(where(1.5)!), 45);
  fireEvent.click(screen.getByRole("button", { name: "Follow what is under it" }));
  await waitFor(() => expect(notices).toHaveLength(1));
  expect(notices[0]).toMatch(/^It follows what was under it for 1\.5 s, then loses it\./);
  expect(keys()!.x!.at(-1)!.at).toBeLessThan(46); // 2.5 s of the file is the title's frame 45
});

it("says so when there is nothing to hold on to, no video under it, or the file cannot be read", async () => {
  where = () => null; // a wall of soft texture, with the title over a part that has too little to tell it apart
  const flat = show({ x: 0.5, y: 0.5 }, 60);
  fireEvent.click(screen.getByRole("button", { name: "Follow what is under it" }));
  await waitFor(() => expect(flat.notices).toHaveLength(1));
  cleanup();
  const nothing = show({ x: 0.5, y: 0.5 }, 10); // the playhead is not on the title
  fireEvent.click(screen.getByRole("button", { name: "Follow what is under it" }));
  expect(nothing.notices).toEqual([MESSAGES.followRefused["not-a-follower"]]);
  cleanup();
  const gone = show({ x: 0.5, y: 0.5 }, 60, { readable: false });
  fireEvent.click(screen.getByRole("button", { name: "Follow what is under it" }));
  await waitFor(() => expect(gone.notices).toEqual([MESSAGES.followUnreadable]));
});

// The square crosses the wall in a straight line.
const line = (seconds: number) => ({ x: 20 + seconds * 30 * 1.5, y: 30 + seconds * 30 * 0.5 });

it("says how far it has come while it follows", async () => {
  where = line;
  const { notices } = show(share(line(2)), 60);
  const carryOn = holdAt(75); // two and a half seconds into the file, three quarters of the way through the title's part
  fireEvent.click(followButton());
  await flush();
  // Three quarters of the reading done, with the second before the playhead still to follow backward.
  expect(screen.getByRole("status").textContent).toMatch(/^Following: 4\d%$/);
  await carryOn();
  await waitFor(() => expect(notices).toEqual([MESSAGES.followed]));
  expect(screen.queryByRole("status")).toBeNull();
});

it("Cancel stops it and changes nothing", async () => {
  where = line;
  const { store, notices, keys } = show(share(line(2)), 60);
  const carryOn = holdAt(75);
  fireEvent.click(followButton());
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await carryOn();
  await flush();
  expect([keys()?.x ?? [], store.getState().queue, notices]).toEqual([[], [], []]);
  expect([screen.queryByRole("status"), screen.queryByRole("button", { name: "Cancel" }), followButton().disabled]).toEqual([null, null, false]);
});

it("carries on while another clip is selected, and is found again, with its Cancel, when this one is", async () => {
  where = line;
  const { store, notices, keys } = show(share(line(2)), 60);
  const carryOn = holdAt(75);
  fireEvent.click(followButton());
  await flush();
  act(() => store.getState().select(["c1"]));
  expect(screen.queryByRole("button", { name: "Follow what is under it" })).toBeNull();
  act(() => store.getState().select(["x1"]));
  expect(screen.getByRole("status").textContent).toMatch(/^Following: \d+%$/);
  expect([followButton().disabled, screen.getByRole("button", { name: "Cancel" }) !== null]).toEqual([true, true]);
  act(() => store.getState().select(["c1"]));
  await carryOn();
  await waitFor(() => expect(notices).toEqual([MESSAGES.followed]));
  expect(keys()!.x!.length).toBeGreaterThan(1);
});

it("with Also follow size and turn on, the clip grows and turns with what is under it", async () => {
  // A plate crosses the wall, growing by a fifth and turning twelve degrees over the title's two seconds.
  const middle = (seconds: number) => ({ x: 100 + 20 * (seconds - 1), y: 70 + 6 * (seconds - 1) });
  picture = (seconds, side) => plateFrame(side, middle(seconds), 1 + 0.1 * (seconds - 1), 6 * (seconds - 1));
  // With no canvas to measure with here, a letter counts as half its size: twenty of them are 640 pixels, a third of the frame.
  const { notices, keys } = show({ x: middle(2).x / 255, y: middle(2).y / 143 }, 60, { words: "follow the plate now" });
  const toggle = screen.getByRole("switch", { name: "Also follow size and turn" });
  expect([toggle.getAttribute("aria-checked"), screen.queryByText(/Its two ends are followed as well/)]).toEqual(["false", null]);
  fireEvent.click(toggle);
  expect(screen.getByText(/Its two ends are followed as well/)).toBeTruthy();
  fireEvent.click(followButton());
  expect((toggle as HTMLButtonElement).disabled).toBe(true); // it waits with the button
  await waitFor(() => expect(notices).toEqual([MESSAGES.followedTurning]));
  const { x, scale, rotation } = keys()!;
  expect([x![0].at, scale![0].at, scale!.at(-1)!.at]).toEqual([0, 0, 59]);
  expect(Math.abs(scale![0].value - 1 / 1.1)).toBeLessThan(0.03);
  expect(Math.abs(scale!.at(-1)!.value - (1 + (0.1 * 59) / 30) / 1.1)).toBeLessThan(0.03);
  expect(Math.abs(rotation![0].value + 6)).toBeLessThan(1.5);
  expect(Math.abs(rotation!.at(-1)!.value - (6 * 59) / 30 + 6)).toBeLessThan(1.5);
});

it("with it off, the clip's size and turn are left alone", async () => {
  where = line;
  const { notices, keys } = show(share(line(2)), 60);
  fireEvent.click(followButton());
  await waitFor(() => expect(notices).toEqual([MESSAGES.followed]));
  expect(Object.keys(keys()!)).toEqual(["x", "y"]);
});

// The camera pans: the wall goes two pixels a frame across the small frame and one up.
const camera = (seconds: number) => ({ x: Math.round(seconds * 30) * 2, y: -Math.round(seconds * 30) });
const stickButton = () => screen.getByRole("button", { name: "Stick to the background" }) as HTMLButtonElement;

it("Stick to the background moves the clip as the camera moves the picture, by its Amount, and says how far it has come", async () => {
  picture = (seconds) => ({ rgba: wall(null, camera(seconds)), ...FRAME });
  const { store, notices, keys } = show({ x: 0.5, y: 0.5 }, 60);
  expect(screen.getByText(/Amount 100% is fixed to the background/)).toBeTruthy();
  expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("100");
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "50" } });
  fireEvent.blur(screen.getByLabelText("Amount"));
  expect(store.getState().queue).toEqual([]); // the depth is how the button works, not a change to the project
  const carryOn = holdAt(60);
  fireEvent.click(stickButton());
  await flush();
  expect(screen.getByRole("status").textContent).toMatch(/^Looking at the motion: 4\d%$/);
  expect([stickButton().disabled, followButton().disabled, (screen.getByLabelText("Amount") as HTMLInputElement).disabled]).toEqual([true, true, true]);
  await carryOn();
  await waitFor(() => expect(notices).toEqual([MESSAGES.stuck]));
  expect(scanned).toEqual([{ from: 1, to: 3, side: 192 }]);
  // Half the camera's move: the wall goes 118 pixels of 160 across in the title's 59 frames, the title half of that.
  const { x, y } = keys()!;
  expect([x![0].at, x!.at(-1)!.at]).toEqual([0, 59]);
  expect(Math.abs(x!.at(-1)!.value - x![0].value - (0.5 * 118) / 160)).toBeLessThan(0.006);
  expect(Math.abs(y!.at(-1)!.value - y![0].value + (0.5 * 59) / 90)).toBeLessThan(0.008);
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["stick to background"]);
  expect(screen.queryByRole("status")).toBeNull();
});

it("Cancel stops sticking to the background and changes nothing", async () => {
  picture = (seconds) => ({ rgba: wall(null, camera(seconds)), ...FRAME });
  const { store, notices } = show({ x: 0.5, y: 0.5 }, 60);
  const carryOn = holdAt(60);
  fireEvent.click(stickButton());
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await carryOn();
  await flush();
  expect([store.getState().queue, notices, stickButton().disabled, screen.queryByRole("status")]).toEqual([[], [], false, null]);
});

it("is for a text, a shape or an image, and off for someone who can't edit", () => {
  show({ x: 0.5, y: 0.5 }, 60, { canEdit: false });
  expect([followButton().disabled, stickButton().disabled, (screen.getByLabelText("Amount") as HTMLInputElement).disabled]).toEqual([true, true, true]);
  expect((screen.getByRole("switch", { name: "Also follow size and turn" }) as HTMLButtonElement).disabled).toBe(true);
  cleanup();
  const store = makeStore({ doc: doc({ x: 0.5, y: 0.5 }) });
  store.getState().select(["c1"]);
  render(
    <EditorProvider store={store}>
      <MediaProvider services={pretendMediaServices([assetView()])}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  expect(screen.queryByRole("heading", { name: "Follow" })).toBeNull();
});

it("under a camera, Position's Depth and Follow's Amount are two fields with two names", () => {
  const d = doc({ x: 0.5, y: 0.5 });
  // A camera on a track in front of the title's, so Position shows the title's own Depth.
  d.tracks.push({ id: "k", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [{ id: "cam", type: "camera", start: 0, duration: 300, transform: { ...DEFAULT_TRANSFORM } } as never] });
  const store = makeStore({ doc: d });
  store.getState().select(["x1"]);
  render(
    <EditorProvider store={store}>
      <MediaProvider services={pretendMediaServices([assetView()])}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  const section = (name: string) => screen.getByRole("heading", { name }).closest("section")!;
  expect(screen.getAllByLabelText("Depth")).toHaveLength(1);
  expect(section("Position").contains(screen.getByLabelText("Depth"))).toBe(true);
  expect(section("Follow").contains(screen.getByLabelText("Amount"))).toBe(true);
  expect(section("Follow").textContent).toMatch(/Amount 100% is fixed to the background/);
});
