import { describe, expect, it } from "vitest";
import { followClip, type FollowDeps, type Scan } from "@/lib/editor/follow-job";
import { MESSAGES } from "@/lib/editor/messages";
import type { ScanStep } from "@/lib/editor/scan-step";
import { packMoves } from "@/lib/media/steady";
import { DEFAULT_TRANSFORM, type Keyframe, type TimelineDoc } from "@/lib/timeline";
import { assetView } from "../helpers/media-services";
import { docWithCaptions } from "../helpers/docs";
import { makeStore, noticesOf, text, video } from "./fixtures";
import { FRAME, blank, plateFrame, share, wall } from "./follow-scene";

type Place = { x: number; y: number };

// A 16:9 project: the video c1 from frame 0 for ten seconds, and the title x1 on it from 1 s to 3 s.
function doc(at: Place, change: (d: TimelineDoc) => void = () => {}): TimelineDoc {
  const d = docWithCaptions("long_16x9");
  d.tracks[0].clips = [video("c1", 0, 300)];
  d.tracks[1].clips = [text("x1", 30, 60, { transform: { ...DEFAULT_TRANSFORM, ...at } })];
  change(d);
  return d;
}

// The video the scanner "reads", thirty frames a second: a patterned square on a textured wall, at `where` for each
// second of the file (null once it is gone), or whatever `picture` paints. Each frame read is counted, and `after`
// runs once it is handed over.
type Picture = { rgba: Uint8ClampedArray; width: number; height: number };
type SetUp = { at: Place; playhead: number; where: (seconds: number) => Place | null; picture?: (seconds: number, side: number) => Picture; change?: (d: TimelineDoc) => void; after?: (read: number) => void; deps?: Partial<FollowDeps> };
function setUp(opts: SetUp) {
  const store = makeStore({ doc: doc(opts.at, opts.change) });
  store.getState().seek(opts.playhead);
  const scanned: { from: number; to: number; side: number }[] = [];
  const state = { read: 0, turns: 0 };
  const scan: Scan = async (_blob, from, to, side, each) => {
    scanned.push({ from, to, side });
    for (let f = Math.round(from * 30); f < Math.round(to * 30); f++) {
      state.read++;
      const shown = opts.picture ? opts.picture(f / 30, side) : { rgba: wall(opts.where(f / 30)), ...FRAME };
      const more = each(f / 30, shown.rgba, shown.width, shown.height);
      opts.after?.(state.read);
      if (more === false) break;
    }
    return true;
  };
  const control = new AbortController();
  const steps: ScanStep[] = [];
  const deps: FollowDeps = {
    store,
    asset: () => assetView({ width: 1920, height: 1080 }),
    readFile: async () => new Blob(["x"]),
    scan,
    sizer: { source: () => ({ width: 1920, height: 1080 }), measure: (_clip, s) => s.length * 30 },
    pace: async () => void state.turns++,
    ...opts.deps,
  };
  const run = (turn = false) => followClip(deps, "x1", { turn, signal: control.signal, onStep: (step) => steps.push(step) });
  const keys = () => (store.getState().doc.tracks[1].clips[0] as { keyframes?: Partial<Record<"x" | "y" | "scale" | "rotation", Keyframe[]>> }).keyframes;
  return { store, run, control, steps, scanned, state, keys, notices: noticesOf(store) };
}

describe("following what is under a clip", () => {
  // The square crosses the wall in a straight line: 1.5 small pixels a frame across, half a pixel down.
  const line = (seconds: number) => ({ x: 20 + seconds * 30 * 1.5, y: 30 + seconds * 30 * 0.5 });

  it("follows it forward as the frames are read and backward after, and gives the clip its keyframes as one change", async () => {
    const { store, run, steps, scanned, keys, notices } = setUp({ at: share(line(2)), playhead: 60, where: line });
    await run();
    expect(notices).toEqual([MESSAGES.followed]);
    expect(scanned).toEqual([{ from: 1, to: 3, side: 256 }]); // the part of the file the title is over
    const { x, y } = keys()!;
    expect(x!.length).toBeLessThanOrEqual(30);
    expect([x![0].at, x!.at(-1)!.at]).toEqual([0, 59]);
    const [first, last] = [share(line(1)), share(line(1 + 59 / 30))];
    expect(Math.abs(x![0].value - first.x)).toBeLessThan(0.012);
    expect(Math.abs(y![0].value - first.y)).toBeLessThan(0.02);
    expect(Math.abs(x!.at(-1)!.value - last.x)).toBeLessThan(0.012);
    expect(Math.abs(y!.at(-1)!.value - last.y)).toBeLessThan(0.02);
    expect(keys()!.scale ?? []).toEqual([]); // its size and turn are left alone unless asked for
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["follow"]);
    store.getState().undo();
    expect(keys()?.x ?? []).toEqual([]);
    // It said the file was being fetched, and then how far it had come, never going back.
    expect(steps[0]).toEqual({ stage: "reading" });
    const shares = steps.slice(1).map((step) => (step.stage === "looking" ? step.share : -1));
    expect(shares.every((s, i) => s >= 0 && s <= 1 && (i === 0 || s >= shares[i - 1]))).toBe(true);
    expect(shares.at(-1)).toBe(1);
  });

  it("lets the page have a turn before each frame it follows backward", async () => {
    const { run, state } = setUp({ at: share(line(2)), playhead: 60, where: line });
    await run();
    expect(state.turns).toBe(30); // the second of the file before the playhead's frame
  });

  it("stops reading where the thing is lost, and says how far it followed", async () => {
    const until = (seconds: number) => (seconds < 2.5 ? { x: 40 + seconds * 20, y: 45 } : null);
    const { run, state, keys, notices } = setUp({ at: share(until(1.5)!), playhead: 45, where: until });
    await run();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/^It follows what was under it for 1\.5 s, then loses it\./);
    expect(keys()!.x!.at(-1)!.at).toBeLessThan(46); // 2.5 s of the file is the title's frame 45
    expect(state.read).toBeLessThan(50); // of the sixty frames the title is over
  });

  it("Cancel while it reads stops the reading, changes nothing and says nothing", async () => {
    let stop = () => {};
    const { store, run, control, state, notices } = setUp({ at: share(line(2)), playhead: 60, where: line, after: (read) => read === 40 && stop() });
    stop = () => control.abort();
    await run();
    expect([state.read, store.getState().queue, notices]).toEqual([41, [], []]);
  });

  it("Cancel while it follows backward stops there", async () => {
    let stop = () => {};
    let turns = 0;
    const { store, run, control, notices } = setUp({ at: share(line(2)), playhead: 60, where: line, deps: { pace: async () => void (++turns === 5 && stop()) } });
    stop = () => control.abort();
    await run();
    expect([turns, store.getState().queue, notices]).toEqual([5, [], []]);
  });

  it("says so when there is nothing to hold on to, no video under it, or the file cannot be read", async () => {
    const flat = setUp({ at: { x: 0.5, y: 0.5 }, playhead: 60, where: () => null, picture: () => ({ rgba: blank(), ...FRAME }) });
    await flat.run();
    expect([flat.notices, flat.store.getState().queue]).toEqual([[MESSAGES.followLost], []]);
    const off = setUp({ at: { x: 0.5, y: 0.5 }, playhead: 10, where: () => null }); // the playhead is not on the title
    await off.run();
    expect([off.notices, off.scanned]).toEqual([[MESSAGES.followRefused["not-a-follower"]], []]);
    for (const readFile of [async () => null, async () => Promise.reject(new Error("offline"))]) {
      const gone = setUp({ at: { x: 0.5, y: 0.5 }, playhead: 60, where: () => null, deps: { readFile } });
      await gone.run();
      expect(gone.notices).toEqual([MESSAGES.followUnreadable]);
    }
    const broken = setUp({ at: { x: 0.5, y: 0.5 }, playhead: 60, where: () => null, deps: { scan: async () => false } });
    await broken.run();
    expect(broken.notices).toEqual([MESSAGES.followUnreadable]);
  });

  it("leaves a clip alone that was moved while the video was read", async () => {
    let move = () => {};
    const made = setUp({ at: share(line(2)), playhead: 60, where: line, after: (read) => read === 10 && move() });
    move = () => void made.store.getState().edit([{ op: "move_clip", clipId: "x1", start: 40 }], "move");
    await made.run();
    expect([made.store.getState().queue.map((edit) => edit.label), made.notices]).toEqual([["move"], []]);
  });

  it("takes each frame of the clip from its own moment of the file, whatever the video's speed", async () => {
    // At double speed the title's two seconds are four of the file, from 2 s on; the square moves half as fast.
    const slow = (seconds: number) => ({ x: 20 + seconds * 30 * 0.75, y: 30 + seconds * 30 * 0.25 });
    const { run, scanned, keys, notices } = setUp({ at: share(slow(4)), playhead: 60, where: slow, change: (d) => Object.assign(d.tracks[0].clips[0], { speed: 2 }) });
    await run();
    expect(notices).toEqual([MESSAGES.followed]);
    expect(scanned).toEqual([{ from: 2, to: 6, side: 256 }]);
    const { x } = keys()!;
    expect([x![0].at, x!.at(-1)!.at]).toEqual([0, 59]);
    expect(Math.abs(x![0].value - share(slow(2)).x)).toBeLessThan(0.012);
    expect(Math.abs(x!.at(-1)!.value - share(slow(2 + (59 * 2) / 30)).x)).toBeLessThan(0.012);
  });

  it("over a stabilized video, it goes where the picture is drawn, not where the file has it", async () => {
    // Every frame of the file is drawn 10% larger and moved 2% across and 1% up.
    const steady = { from: 0, zoom: 1.1, data: packMoves(Array.from({ length: 300 }, () => ({ dx: 0.02, dy: -0.01 }))) };
    const drawn = (p: Place) => ({ x: 0.5 + 0.02 + 1.1 * (share(p).x - 0.5), y: 0.5 - 0.01 + 1.1 * (share(p).y - 0.5) });
    const { run, keys, notices } = setUp({ at: drawn(line(2)), playhead: 60, where: line, change: (d) => Object.assign(d.tracks[0].clips[0], { steady }) });
    await run();
    expect(notices).toEqual([MESSAGES.followed]);
    const { x, y } = keys()!;
    const [first, last] = [drawn(line(1)), drawn(line(1 + 59 / 30))];
    expect(Math.abs(x![0].value - first.x)).toBeLessThan(0.012);
    expect(Math.abs(y![0].value - first.y)).toBeLessThan(0.02);
    expect(Math.abs(x!.at(-1)!.value - last.x)).toBeLessThan(0.012);
    expect(Math.abs(y!.at(-1)!.value - last.y)).toBeLessThan(0.02);
  });
});

describe("following a thing's size and turn too", () => {
  // A plate crosses the wall over the title's two seconds, growing by a fifth and turning twelve degrees as it goes.
  const middle = (seconds: number) => ({ x: 100 + 20 * (seconds - 1), y: 70 + 6 * (seconds - 1) });
  const size = (seconds: number) => 1 + 0.1 * (seconds - 1);
  const turned = (seconds: number) => 6 * (seconds - 1);
  const onPlate = (p: Place) => ({ x: p.x / 255, y: p.y / 143 });
  // The title is as wide as `wide` project pixels, whatever it says.
  const sizer = (wide: number): FollowDeps["sizer"] => ({ source: () => ({ width: 1920, height: 1080 }), measure: () => wide });
  const valueAt = (list: Keyframe[], at: number) => {
    const after = list.findIndex((k) => k.at >= at);
    const [a, b] = [list[Math.max(0, after - 1)], list[after]];
    return b.at === a.at ? a.value : a.value + ((b.value - a.value) * (at - a.at)) / (b.at - a.at);
  };

  it("gives the clip scale and rotation keyframes beside x and y: its own size and turn at the playhead, growing and turning with the thing from there", async () => {
    // The title is as long as the plate at its own size: 660 of 1920 pixels, 88 of 256.
    const { store, run, scanned, keys, notices } = setUp({
      at: onPlate(middle(2)),
      playhead: 60,
      where: () => null,
      picture: (seconds, side) => plateFrame(side, middle(seconds), size(seconds), turned(seconds)),
      deps: { sizer: sizer(660) },
    });
    await run(true);
    expect(notices).toEqual([MESSAGES.followedTurning]);
    expect(scanned).toEqual([{ from: 1, to: 3, side: 256 }]);
    const { x, y, scale, rotation } = keys()!;
    expect([x![0].at, x!.at(-1)!.at, scale![0].at, scale!.at(-1)!.at, rotation![0].at, rotation!.at(-1)!.at]).toEqual([0, 59, 0, 59, 0, 59]);
    expect(scale!.map((k) => k.at)).toEqual(rotation!.map((k) => k.at));
    // At the playhead it is as it was put; before, smaller and turned back; after, larger and turned on.
    for (const at of [0, 15, 30, 45, 59]) {
      const seconds = 1 + at / 30;
      expect(Math.abs(valueAt(scale!, at) - size(seconds) / size(2)), `size at ${at}`).toBeLessThan(0.03);
      expect(Math.abs(valueAt(rotation!, at) - (turned(seconds) - turned(2))), `turn at ${at}`).toBeLessThan(1.5);
      expect(Math.abs(valueAt(x!, at) - onPlate(middle(seconds)).x), `x at ${at}`).toBeLessThan(0.012);
      expect(Math.abs(valueAt(y!, at) - onPlate(middle(seconds)).y), `y at ${at}`).toBeLessThan(0.02);
    }
    // One change, which an undo takes back whole.
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["follow"]);
    store.getState().undo();
    expect([keys()?.x ?? [], keys()?.scale ?? [], keys()?.rotation ?? []]).toEqual([[], [], []]);
  });

  it("starts from the size and turn the clip has at the playhead", async () => {
    // Half size and turned 6 degrees with the plate: its ends then lie along the plate, half as far out.
    const { run, keys } = setUp({
      at: onPlate(middle(2)),
      playhead: 60,
      where: () => null,
      picture: (seconds, side) => plateFrame(side, middle(seconds), size(seconds), turned(seconds)),
      change: (d) => Object.assign(d.tracks[1].clips[0].transform, { scale: 0.5, rotation: 6 }),
      deps: { sizer: sizer(1320) },
    });
    await run(true);
    const { scale, rotation } = keys()!;
    expect(Math.abs(valueAt(scale!, 30) - 0.5)).toBeLessThan(0.015);
    expect(Math.abs(valueAt(rotation!, 30) - 6)).toBeLessThan(1);
    expect(Math.abs(valueAt(scale!, 59) - (0.5 * size(1 + 59 / 30)) / size(2))).toBeLessThan(0.02);
    expect(Math.abs(valueAt(rotation!, 0) - 0)).toBeLessThan(1.5);
  });

  it("reads the video larger for a small clip, so its two ends are still well apart", async () => {
    // A title 300 pixels wide on a plate half the size: 40 of 256 pixels across, too near at the usual size.
    const half = { x: 22, y: 8 };
    const { run, scanned, keys, notices } = setUp({
      at: onPlate(middle(2)),
      playhead: 60,
      where: () => null,
      picture: (seconds, side) => plateFrame(side, middle(seconds), size(seconds), turned(seconds), half),
      deps: { sizer: sizer(300) },
    });
    await run(true);
    expect(scanned).toEqual([{ from: 1, to: 3, side: 436 }]); // 68 pixels for 300 of 1920
    expect(notices).toEqual([MESSAGES.followedTurning]);
    const { scale, rotation } = keys()!;
    expect(Math.abs(valueAt(scale!, 59) - size(1 + 59 / 30) / size(2))).toBeLessThan(0.04);
    expect(Math.abs(valueAt(rotation!, 0) - (turned(1) - turned(2)))).toBeLessThan(2);
  });

  it("is refused for a clip too small to tell size or turn by, before the video is read", async () => {
    const { store, run, scanned, notices } = setUp({ at: { x: 0.5, y: 0.5 }, playhead: 60, where: () => null, deps: { sizer: sizer(100) } });
    await run(true);
    expect([notices, scanned, store.getState().queue]).toEqual([[MESSAGES.followRefused.small], [], []]);
    // The same clip still follows by position alone.
    const plain = setUp({ at: { x: 0.5, y: 0.5 }, playhead: 60, where: () => null, deps: { sizer: sizer(100) } });
    await plain.run(false);
    expect(plain.notices).toEqual([MESSAGES.followed]);
  });

  it("follows by position alone where the ends have nothing to go by, and says its size and turn were left", async () => {
    // A square under the title's middle on a flat grey frame: its middle can be followed, its two ends cannot.
    const lone = (seconds: number, side: number) => {
      const picture = { rgba: blank(), ...FRAME };
      void side;
      const at = { x: 60 + 10 * seconds, y: 45 };
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) picture.rgba.set(new Array(3).fill((dx + dy) % 2 === 0 ? 250 : 60), ((at.y + dy) * FRAME.width + Math.round(at.x) + dx) * 4);
      return picture;
    };
    const { run, keys, notices } = setUp({ at: share({ x: 80, y: 45 }), playhead: 60, where: () => null, picture: lone, deps: { sizer: sizer(1200) } });
    await run(true);
    expect(notices).toEqual([MESSAGES.followed + MESSAGES.followTurnNone]);
    expect([keys()!.x!.length > 1, keys()!.scale ?? [], keys()!.rotation ?? []]).toEqual([true, [], []]);
  });

  it("says for how long its size and turn follow when an end is lost before the middle is", async () => {
    // From two and a half seconds on the plate is cut short, the middle of it still there: an end has nothing under it.
    const cut = (seconds: number, side: number) => plateFrame(side, middle(seconds), size(seconds), turned(seconds), seconds < 2.5 ? { x: 44, y: 14 } : { x: 16, y: 14 });
    const { run, keys, notices } = setUp({ at: onPlate(middle(2)), playhead: 60, where: () => null, picture: cut, deps: { sizer: sizer(660) } });
    await run(true);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatch(/^It now follows what was under it\. Its position keyframes are in the Effects tab\. Its size and turn follow for 1\.[4-6] s only/);
    expect(keys()!.x!.at(-1)!.at).toBe(59);
    expect(keys()!.scale!.at(-1)!.at).toBeLessThan(47);
  });
});
