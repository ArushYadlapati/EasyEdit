import { describe, expect, it } from "vitest";
import { followMask, type FollowDeps, type Scan } from "@/lib/editor/follow-job";
import { maskFollowOps, maskFollowPlan, maskPlace } from "@/lib/editor/mask-follow";
import { MESSAGES } from "@/lib/editor/messages";
import type { ScanStep } from "@/lib/editor/scan-step";
import { packMoves } from "@/lib/media/steady";
import { DEFAULT_TRANSFORM, applyOps, maskAt, prepareOps, type Clip, type Keyframe, type Mask, type MediaClip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { assetView } from "../helpers/media-services";
import { docWithCaptions } from "../helpers/docs";
import { makeStore, noticesOf, text, video } from "./fixtures";
import { FRAME, blank, share, wall } from "./follow-scene";

type Place = { x: number; y: number };
const MASK: Mask = { shape: "ellipse", x: 0.5, y: 0.5, width: 0.2, height: 0.3, feather: 0.1 };
const SOURCE = { width: 1920, height: 1080 };
const sizeOf = () => SOURCE;
const ADJ = (extra: Record<string, unknown> = {}) => ({ id: "adj", type: "adjustment", start: 30, duration: 60, transform: { ...DEFAULT_TRANSFORM }, adjust: { blur: 10 }, mask: { ...MASK }, ...extra }) as Clip;

// A 16:9 project: the video c1 from frame 0 for three seconds, with a mask; an overlay track over it, empty unless
// `change` puts an adjustment layer there.
function doc(mask: Partial<Mask> | null, change: (d: TimelineDoc) => void = () => {}): TimelineDoc {
  const d = docWithCaptions("long_16x9");
  d.tracks[0].clips = [video("c1", 0, 90, { mask: mask && { ...MASK, ...mask } })];
  d.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [] });
  change(d);
  return d;
}
const c1Of = (d: TimelineDoc) => d.tracks[0].clips[0] as MediaClip;

describe("which video a mask follows on", () => {
  it("a video's own mask: its middle is a place of the file, in shares of the part its crop leaves, wherever the clip is", () => {
    const placed = doc({ x: 0.25, y: 0.75 }, (d) => Object.assign(c1Of(d).transform, { x: 0.3, scale: 0.5, rotation: 30, flipH: true }));
    expect(maskFollowPlan(placed, "c1", 45, sizeOf)).toMatchObject({ ok: true, own: true, from: 0, to: 90, at: 45, file: { u: 0.25, v: 0.75 } });
    const cropped = doc({ x: 0.25, y: 0.5 }, (d) => (c1Of(d).transform.crop = { left: 0.2, top: 0.1, right: 0.2, bottom: 0.3 }));
    const plan = maskFollowPlan(cropped, "c1", 45, sizeOf);
    expect(plan).toMatchObject({ ok: true, file: { u: expect.closeTo(0.35, 9), v: expect.closeTo(0.4, 9) } });
    // And back: the place found as the mask's middle.
    if (!plan.ok) throw new Error("planned");
    expect(maskPlace(cropped, plan, SOURCE, 45, { u: 0.35, v: 0.4 })).toEqual({ x: expect.closeTo(0.25, 9), y: expect.closeTo(0.5, 9) });
  });
  it("a keyed mask is followed from where its middle is at the playhead", () => {
    const d = doc({}, (d) => (c1Of(d).keyframes = { maskX: [{ at: 0, value: 0.2 }, { at: 40, value: 0.6 }] }));
    expect(maskFollowPlan(d, "c1", 20, sizeOf)).toMatchObject({ ok: true, file: { u: expect.closeTo(0.4, 9), v: 0.5 } });
  });
  it("an adjustment layer's mask: the video under its middle, in the picture as drawn, a stabilized one's file place under it", () => {
    const small = doc(null, (d) => {
      Object.assign(c1Of(d).transform, { scale: 0.5 });
      d.tracks[1].clips = [ADJ({ mask: { ...MASK, x: 0.6, y: 0.45 } })];
    });
    const plan = maskFollowPlan(small, "adj", 45, sizeOf);
    // The picture is half the frame, in its middle: the frame's 0.6 is the picture's 0.7.
    expect(plan).toMatchObject({ ok: true, own: false, from: 30, to: 90, file: { u: expect.closeTo(0.7, 9), v: expect.closeTo(0.4, 9) } });
    if (!plan.ok) throw new Error("planned");
    expect(plan.video.id).toBe("c1");
    expect(maskPlace(small, plan, SOURCE, 45, { u: 0.7, v: 0.4 })).toEqual({ x: expect.closeTo(0.6, 9), y: expect.closeTo(0.45, 9) });
    const steady = { from: 0, zoom: 1.25, data: packMoves(Array.from({ length: 90 }, () => ({ dx: 0.1, dy: 0 }))) };
    const steadied = doc(null, (d) => {
      Object.assign(c1Of(d), { steady });
      d.tracks[1].clips = [ADJ({ mask: { ...MASK, x: 0.6, y: 0.5 } })];
    });
    // Drawn 1.25 times larger and moved a tenth across: the frame's 0.6 shows the file's 0.5.
    const held = maskFollowPlan(steadied, "adj", 45, sizeOf);
    expect(held).toMatchObject({ ok: true, file: { u: expect.closeTo(0.5, 9), v: expect.closeTo(0.5, 9) } });
    if (!held.ok) throw new Error("planned");
    expect(maskPlace(steadied, held, SOURCE, 45, { u: 0.5, v: 0.5 })).toEqual({ x: expect.closeTo(0.6, 9), y: expect.closeTo(0.5, 9) });
  });
  it("an adjustment layer's mask over a stretched video: the place of the file the picture is drawn with under its middle", () => {
    // Twice as wide for its height at full size, a 16:9 picture is drawn twice the frame's width: the frame's 0.75 is
    // a quarter of the frame right of the middle, an eighth of the picture's width, so the file's 0.625.
    const wide = doc(null, (d) => {
      Object.assign(c1Of(d).transform, { stretch: 2 });
      d.tracks[1].clips = [ADJ({ mask: { ...MASK, x: 0.75, y: 0.5 } })];
    });
    const plan = maskFollowPlan(wide, "adj", 45, sizeOf);
    expect(plan).toMatchObject({ ok: true, file: { u: expect.closeTo(0.625, 9), v: expect.closeTo(0.5, 9) } });
    if (!plan.ok) throw new Error("planned");
    expect(maskPlace(wide, plan, SOURCE, 45, { u: 0.625, v: 0.5 })).toEqual({ x: expect.closeTo(0.75, 9), y: expect.closeTo(0.5, 9) });
    // Half that size, it is as wide as the frame: a place is where it is on the frame.
    const fitted = doc(null, (d) => {
      Object.assign(c1Of(d).transform, { scale: 0.5, stretch: 2 });
      d.tracks[1].clips = [ADJ({ mask: { ...MASK, x: 0.75, y: 0.5 } })];
    });
    expect(maskFollowPlan(fitted, "adj", 45, sizeOf)).toMatchObject({ ok: true, file: { u: expect.closeTo(0.75, 9), v: expect.closeTo(0.5, 9) } });
  });
  it("says why it cannot", () => {
    const why = (d: TimelineDoc, clipId: string, playhead = 45) => {
      const plan = maskFollowPlan(d, clipId, playhead, sizeOf);
      return plan.ok ? "ok" : plan.why;
    };
    const titled = doc({}, (d) => (d.tracks[2].clips = [text("x1", 0, 60)]));
    expect(why(titled, "x1")).toBe("not-maskable");
    expect(why(doc(null), "c1")).toBe("no-mask");
    expect(why(doc({}), "c1", 95)).toBe("not-here");
    expect(why(doc({}, (d) => (d.tracks[0].locked = true)), "c1")).toBe("locked");
    expect(why(doc({}, (d) => Object.assign(c1Of(d), { speed: -1, in: 89 })), "c1")).toBe("backward");
    expect(why(doc({}, (d) => Object.assign(c1Of(d), { speed: 0 })), "c1")).toBe("backward");
    expect(why(doc({}, (d) => (c1Of(d).duration = 901)), "c1")).toBe("too-long");
    expect(why(doc({}, (d) => (c1Of(d).duration = 900)), "c1")).toBe("ok");
    expect(why(doc({ x: 1.5 }), "c1")).toBe("off-picture");
    // An adjustment layer's: no video under the middle (the picture is small and the middle is off it), one turned
    // or moving by keyframes, and one on a track over the layer, which it does not change.
    const over = (change: (d: TimelineDoc) => void, mask: Partial<Mask> = {}) => doc(null, (d) => { change(d); d.tracks[1].clips = [ADJ({ mask: { ...MASK, ...mask } })]; });
    expect(why(over((d) => Object.assign(c1Of(d).transform, { scale: 0.5 }), { x: 0.1 }), "adj")).toBe("no-video");
    expect(why(over((d) => Object.assign(c1Of(d).transform, { rotation: 10 })), "adj")).toBe("turned");
    expect(why(over((d) => (c1Of(d).keyframes = { x: [{ at: 0, value: 0.5 }] })), "adj")).toBe("turned");
    const above = doc(null, (d) => {
      d.tracks[1].clips = [{ ...d.tracks[0].clips[0], id: "c9" }];
      d.tracks[0].clips = [ADJ()];
      d.tracks[0].kind = "overlay";
    });
    expect(why(above, "adj")).toBe("no-video");
  });
});

describe("the edit a mask that follows gets", () => {
  it("is maskX and maskY keyframes in the clip's own frames, evened out and thinned as Follow's are, its size left alone", () => {
    const found = Array.from({ length: 60 }, (_, i) => ({ frame: 30 + i, x: 0.2 + i * 0.01, y: 0.5 }));
    const ops = maskFollowOps({ id: "adj", start: 30, duration: 60 }, found);
    expect(ops).toEqual([{ op: "update_clip", clipId: "adj", patch: { keyframes: { maskX: [{ at: 0, value: 0.2 }, { at: 59, value: 0.79 }], maskY: [{ at: 0, value: 0.5 }, { at: 59, value: 0.5 }] } } }]);
    const d = doc(null, (d) => (d.tracks[1].clips = [ADJ()]));
    const done = applyOps(d, prepareOps(ops));
    const adj = done.doc.tracks[1].clips[0];
    expect(maskAt(adj, 60)).toEqual({ ...MASK, x: expect.closeTo(0.5, 9) });
    expect(JSON.parse(JSON.stringify(done.inverse))[0].patch).toEqual({ keyframes: { maskX: [], maskY: [] } });
  });
  it("keeps a middle found far off the picture to what a mask may be, and is nothing with fewer than two frames", () => {
    const ops = maskFollowOps({ id: "c1", start: 0, duration: 90 }, [{ frame: 0, x: -3, y: 0.5 }, { frame: 80, x: 5, y: 0.5 }]);
    expect((ops[0] as unknown as { patch: { keyframes: { maskX: Keyframe[] } } }).patch.keyframes.maskX).toEqual([{ at: 0, value: -1 }, { at: 80, value: 2 }]);
    expect(maskFollowOps({ id: "c1", start: 0, duration: 90 }, [{ frame: 3, x: 0.5, y: 0.5 }])).toEqual([]);
  });
});

// The video the scanner "reads", thirty frames a second: a patterned square on a textured wall, at `where` for each
// second of the file (null once it is gone).
type SetUp = { mask?: Partial<Mask> | null; playhead: number; where: (seconds: number) => Place | null; picture?: () => Uint8ClampedArray; change?: (d: TimelineDoc) => void; after?: (read: number) => void; deps?: Partial<FollowDeps> };
function setUp(opts: SetUp) {
  const store = makeStore({ doc: doc(opts.mask === undefined ? {} : opts.mask, opts.change) });
  store.getState().seek(opts.playhead);
  const scanned: { from: number; to: number; side: number }[] = [];
  const state = { read: 0, turns: 0 };
  const scan: Scan = async (_blob, from, to, side, each) => {
    scanned.push({ from, to, side });
    for (let f = Math.round(from * 30); f < Math.round(to * 30); f++) {
      state.read++;
      const more = each(f / 30, opts.picture ? opts.picture() : wall(opts.where(f / 30)), FRAME.width, FRAME.height);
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
    sizer: { source: () => SOURCE, measure: (_clip, s) => s.length * 30 },
    pace: async () => void state.turns++,
    ...opts.deps,
  };
  const run = (clipId = "c1") => followMask(deps, clipId, { signal: control.signal, onStep: (step) => steps.push(step) });
  const clip = (id = "c1") => store.getState().doc.tracks.flatMap((t) => t.clips).find((c) => c.id === id) as Clip & { keyframes?: Partial<Record<"maskX" | "maskY" | "maskWidth", Keyframe[]>>; mask?: Mask | null };
  return { store, run, control, steps, scanned, state, clip, notices: noticesOf(store) };
}

describe("a mask following what is under its middle", () => {
  // The square crosses the wall in a straight line: a small pixel a frame across, a third of one down.
  const line = (seconds: number) => ({ x: 30 + seconds * 30, y: 30 + seconds * 10 });
  const near = (keys: Keyframe[] | undefined, at: number, value: number, within = 0.012) => {
    const k = keys!.find((key) => key.at === at);
    expect(k, `a keyframe at ${at}`).toBeTruthy();
    expect(Math.abs(k!.value - value)).toBeLessThan(within);
  };

  it("a video's own mask gets maskX and maskY keyframes that keep its middle on the thing, as one change", async () => {
    const { store, run, steps, scanned, clip, notices } = setUp({ mask: share(line(2)), playhead: 60, where: line });
    await run();
    expect(notices).toEqual([MESSAGES.maskFollowed]);
    expect(scanned).toEqual([{ from: 0, to: 3, side: 256 }]); // the whole clip
    const { maskX, maskY } = clip().keyframes!;
    expect([maskX![0].at, maskX!.at(-1)!.at]).toEqual([0, 89]);
    near(maskX, 0, share(line(0)).x);
    near(maskY, 0, share(line(0)).y, 0.02);
    near(maskX, 89, share(line(89 / 30)).x);
    near(maskY, 89, share(line(89 / 30)).y, 0.02);
    // Its size, shape and soft edge, and the clip's own place, are left as they were.
    expect(Object.keys(clip().keyframes!).sort()).toEqual(["maskX", "maskY"]);
    expect(clip().mask).toEqual({ ...MASK, ...share(line(2)) });
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["follow mask"]);
    // It said the file was being fetched, and then how far it had come, never going back.
    expect(steps[0]).toEqual({ stage: "reading" });
    const shares = steps.slice(1).map((step) => (step.stage === "looking" ? step.share : -1));
    expect(shares.every((s, i) => s >= 0 && s <= 1 && (i === 0 || s >= shares[i - 1]))).toBe(true);
    expect(shares.at(-1)).toBe(1);
    store.getState().undo();
    expect(clip().keyframes).toEqual({ maskX: [], maskY: [] });
  });

  it("a video's own mask stays in its picture's shares wherever the clip is placed, cropped or stabilized", async () => {
    // Half the frame's size, moved and cropped a fifth from the left; every frame drawn larger and moved.
    const steady = { from: 0, zoom: 1.1, data: packMoves(Array.from({ length: 90 }, () => ({ dx: 0.02, dy: -0.01 }))) };
    const shown = (p: Place) => ({ x: (share(p).x - 0.2) / 0.8, y: share(p).y });
    const { run, clip, notices } = setUp({
      mask: shown(line(2)),
      playhead: 60,
      where: line,
      change: (d) => Object.assign(c1Of(d), { steady, transform: { ...DEFAULT_TRANSFORM, x: 0.3, scale: 0.5, crop: { left: 0.2, top: 0, right: 0, bottom: 0 } } }),
    });
    await run();
    expect(notices).toEqual([MESSAGES.maskFollowed]);
    const { maskX, maskY } = clip().keyframes!;
    near(maskX, 0, shown(line(0)).x, 0.015);
    near(maskX, 89, shown(line(89 / 30)).x, 0.015);
    near(maskY, 89, shown(line(89 / 30)).y, 0.02);
  });

  it("an adjustment layer's mask follows the video under it, where the picture is drawn, in the layer's own frames", async () => {
    // The video is drawn at half size in the frame's middle, and stabilized: 10% larger, moved 2% across, 1% up.
    const steady = { from: 0, zoom: 1.1, data: packMoves(Array.from({ length: 90 }, () => ({ dx: 0.02, dy: -0.01 }))) };
    const drawn = (p: Place) => {
      const [u, v] = [0.5 + 0.02 + 1.1 * (share(p).x - 0.5), 0.5 - 0.01 + 1.1 * (share(p).y - 0.5)];
      return { x: 0.5 + (u - 0.5) * 0.5, y: 0.5 + (v - 0.5) * 0.5 };
    };
    const { run, clip, notices, scanned } = setUp({
      mask: null,
      playhead: 60,
      where: line,
      change: (d) => {
        Object.assign(c1Of(d), { steady, transform: { ...DEFAULT_TRANSFORM, scale: 0.5 } });
        d.tracks[1].clips = [ADJ({ mask: { ...MASK, ...drawn(line(2)) } })];
      },
    });
    await run("adj");
    expect(notices).toEqual([MESSAGES.maskFollowed]);
    expect(scanned).toEqual([{ from: 1, to: 3, side: 256 }]); // the part of the file the layer is over
    const { maskX, maskY } = clip("adj").keyframes!;
    expect([maskX![0].at, maskX!.at(-1)!.at]).toEqual([0, 59]);
    near(maskX, 0, drawn(line(1)).x, 0.006);
    near(maskY, 0, drawn(line(1)).y, 0.01);
    near(maskX, 59, drawn(line(1 + 59 / 30)).x, 0.006);
    near(maskY, 59, drawn(line(1 + 59 / 30)).y, 0.01);
    expect(clip("c1").keyframes).toBeUndefined(); // the video itself is left alone
  });

  it("stops reading where the thing is lost, and says how far it followed", async () => {
    const until = (seconds: number) => (seconds < 2.5 ? { x: 40 + seconds * 20, y: 45 } : null);
    const { run, state, clip, notices } = setUp({ mask: share(until(1.5)!), playhead: 45, where: until });
    await run();
    expect(notices).toEqual([MESSAGES.maskFollowedPart(2.5)]);
    expect(clip().keyframes!.maskX!.at(-1)!.at).toBeLessThan(76);
    expect(state.read).toBeLessThan(80);
  });

  it("Cancel while it reads or follows backward changes nothing and says nothing", async () => {
    let stop = () => {};
    const reading = setUp({ playhead: 60, mask: share(line(2)), where: line, after: (read) => read === 70 && stop() });
    stop = () => reading.control.abort();
    await reading.run();
    expect([reading.state.read, reading.store.getState().queue, reading.notices]).toEqual([71, [], []]);
    let turns = 0;
    const back = setUp({ playhead: 60, mask: share(line(2)), where: line, deps: { pace: async () => void (++turns === 5 && stop()) } });
    stop = () => back.control.abort();
    await back.run();
    expect([turns, back.store.getState().queue, back.notices]).toEqual([5, [], []]);
  });

  it("says so when there is nothing to hold on to, when it cannot start, or when the file cannot be read", async () => {
    const flat = setUp({ playhead: 60, where: () => null, picture: blank });
    await flat.run();
    expect([flat.notices, flat.store.getState().queue]).toEqual([[MESSAGES.maskFollowLost], []]);
    const off = setUp({ mask: null, playhead: 60, where: () => null });
    await off.run();
    expect([off.notices, off.scanned]).toEqual([[MESSAGES.maskFollowRefused["no-mask"]], []]);
    const gone = setUp({ playhead: 60, where: () => null, deps: { readFile: async () => null } });
    await gone.run();
    expect(gone.notices).toEqual([MESSAGES.followUnreadable]);
  });

  it("leaves a clip alone whose mask was turned off while the video was read", async () => {
    let change = () => {};
    const made = setUp({ playhead: 60, mask: share(line(2)), where: line, after: (read) => read === 10 && change() });
    change = () => void made.store.getState().edit([{ op: "update_clip", clipId: "c1", patch: { mask: null } }], "mask");
    await made.run();
    expect([made.store.getState().queue.map((edit) => edit.label), made.notices]).toEqual([["mask"], []]);
  });

  // What was found is a place of the file at each moment of it: once the video shows other moments of it, another
  // file, or draws it elsewhere, the path would put the mask where the thing no longer is.
  const steady = { from: 0, zoom: 1.2, data: packMoves(Array.from({ length: 90 }, () => ({ dx: 0.05, dy: 0 }))) };
  it.each<[string, Record<string, unknown>]>([
    ["slipped", { in: 30 }],
    ["sped up", { speed: 2 }],
    ["given a speed ramp", { keyframes: { speed: [{ at: 0, value: 1 }, { at: 120, value: 2 }] } }],
    ["made to play another file", { assetId: "b" }],
    ["cropped", { transform: { crop: { left: 0.2, top: 0, right: 0, bottom: 0 } } }],
  ])("leaves a video's own mask alone when the video was %s while it was read", async (_name, patch) => {
    let change = () => {};
    const made = setUp({ playhead: 60, mask: share(line(2)), where: line, after: (read) => read === 10 && change() });
    change = () => void made.store.getState().edit([{ op: "update_clip", clipId: "c1", patch }], "change");
    await made.run();
    expect([made.store.getState().queue.map((edit) => edit.label), made.notices]).toEqual([["change"], []]);
  });
  it.each<[string, Record<string, unknown>]>([
    ["slipped", { in: 30 }],
    ["sped up", { speed: 2 }],
    ["given a speed ramp", { keyframes: { speed: [{ at: 0, value: 1 }, { at: 120, value: 2 }] } }],
    ["moved", { transform: { x: 0.3 } }],
    ["made larger", { transform: { scale: 1.5 } }],
    ["stabilized", { steady }],
  ])("leaves an adjustment layer's mask alone when the video under it was %s while it was read", async (_name, patch) => {
    let change = () => {};
    const made = setUp({ mask: null, playhead: 60, where: line, change: (d) => (d.tracks[1].clips = [ADJ({ mask: { ...MASK, ...share(line(2)) } })]), after: (read) => read === 10 && change() });
    change = () => void made.store.getState().edit([{ op: "update_clip", clipId: "c1", patch }], "change");
    await made.run("adj");
    expect([made.store.getState().queue.map((edit) => edit.label), made.notices]).toEqual([["change"], []]);
  });
  it("still follows when the video only changed in ways that do not move its picture", async () => {
    let change = () => {};
    const made = setUp({ mask: null, playhead: 60, where: line, change: (d) => (d.tracks[1].clips = [ADJ({ mask: { ...MASK, ...share(line(2)) } })]), after: (read) => read === 10 && change() });
    change = () => void made.store.getState().edit([{ op: "update_clip", clipId: "c1", patch: { volume: 0.5, transform: { opacity: 0.8 }, adjust: { brightness: 0.2 } } }], "change");
    await made.run("adj");
    expect([made.store.getState().queue.map((edit) => edit.label), made.notices]).toEqual([["change", "follow mask"], [MESSAGES.maskFollowed]]);
  });
});

describe("a moving mask, as ops anyone could write", () => {
  const SLIDE: OpInput = { op: "update_clip", clipId: "c1", patch: { keyframes: { maskX: [{ at: 0, value: 0.2 }, { at: 60, value: 0.8, ease: "ease_in_out" }] } } };
  const GROW: OpInput = { op: "update_clip", clipId: "c1", patch: { keyframes: { maskWidth: [{ at: 0, value: 0.2 }, { at: 60, value: 0.6 }], maskHeight: [{ at: 0, value: 0.3 }, { at: 60, value: 0.9 }] } } };
  const BLUR_A_FACE: OpInput = {
    op: "add_clip",
    trackId: "o1",
    clip: {
      id: "blur1", type: "adjustment", start: 0, duration: 180, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "cover" }, adjust: { blur: 24 },
      mask: { shape: "ellipse", x: 0.43, y: 0.27, width: 0.12, height: 0.26, feather: 0.3 },
      keyframes: { maskX: [{ at: 0, value: 0.41 }, { at: 45, value: 0.43 }, { at: 89, value: 0.46 }], maskY: [{ at: 0, value: 0.28 }, { at: 89, value: 0.26 }] },
    } as never,
  };
  // What Follow in the Mask section wrote over the real footage (friends, 6 s, a blurred face; the first and last of
  // its 41 keyframes).
  const FOLLOWED: OpInput = { op: "update_clip", clipId: "blur1", patch: { keyframes: { maskX: [{ at: 0, value: 0.4421 }, { at: 179, value: 0.4383 }], maskY: [{ at: 0, value: 0.2767 }, { at: 179, value: 0.2433 }] } } };
  const STOP: OpInput = { op: "update_clip", clipId: "c1", patch: { keyframes: { maskX: [], maskY: [], maskWidth: [], maskHeight: [] } } };
  const OFF: OpInput = { op: "update_clip", clipId: "c1", patch: { mask: null, keyframes: { maskX: [], maskY: [] } } };
  const run = (d: TimelineDoc, op: OpInput) => applyOps(d, prepareOps([op]));
  const c1 = (d: TimelineDoc) => d.tracks[0].clips[0];

  it("keys the middle and the size, each counted from the clip's own first frame and travelling by its ease", () => {
    const after = run(run(doc({}), SLIDE).doc, GROW).doc;
    expect(maskAt(c1(after), 0)).toEqual({ ...MASK, x: 0.2, width: 0.2, height: 0.3 });
    expect(maskAt(c1(after), 30)).toEqual({ ...MASK, x: expect.closeTo(0.5, 9), width: expect.closeTo(0.4, 9), height: expect.closeTo(0.6, 9) });
    expect(maskAt(c1(after), 89)).toEqual({ ...MASK, x: 0.8, width: 0.6, height: 0.9 });
  });
  it("adds an adjustment layer whose blurred patch moves with a face", () => {
    const after = run(doc(null), BLUR_A_FACE).doc;
    const blur = after.tracks[1].clips[0];
    expect([maskAt(blur, 0)!.x, maskAt(blur, 45)!.x, maskAt(blur, 89)!.y]).toEqual([0.41, 0.43, 0.26]);
    // Following it again puts what was found in place of the hand-made moves, and one undo brings those back.
    const followed = run(after, FOLLOWED);
    expect([maskAt(followed.doc.tracks[1].clips[0], 0)!.x, maskAt(followed.doc.tracks[1].clips[0], 179)!.y]).toEqual([0.4421, 0.2433]);
    const undone = applyOps(followed.doc, prepareOps(JSON.parse(JSON.stringify(followed.inverse)))).doc;
    expect(maskAt(undone.tracks[1].clips[0], 45)!.x).toBe(0.43);
  });
  it("empty lists take the moves off, the mask switched off takes its keyframes too, and each undoes to what was there", () => {
    const moved = run(run(doc({}), SLIDE).doc, GROW);
    const stopped = run(moved.doc, STOP);
    expect(maskAt(c1(stopped.doc), 30)).toBe((c1(stopped.doc) as MediaClip).mask);
    const back = applyOps(stopped.doc, prepareOps(JSON.parse(JSON.stringify(stopped.inverse)))).doc;
    expect(maskAt(c1(back), 89)!.width).toBe(0.6);
    const off = run(run(doc({}), SLIDE).doc, OFF);
    expect([(c1(off.doc) as MediaClip).mask, maskAt(c1(off.doc), 30)]).toEqual([null, null]);
    const on = applyOps(off.doc, prepareOps(JSON.parse(JSON.stringify(off.inverse)))).doc;
    expect(maskAt(c1(on), 89)!.x).toBe(0.8);
  });
});
