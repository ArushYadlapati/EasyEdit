import { describe, expect, it } from "vitest";
import type { Sizer } from "@/lib/editor/clip-box";
import { FOLLOW_MAX_SECONDS, FOLLOW_SIDE, PAIR_SIDE_MOST, STICK_TOLERANCE, filePlace, followEnds, followOps, followPlan, frameToPicture, pairFits, pairSide, pairStart, pictureToFrame, shownPlace, stuckPlaces, turnsOf } from "@/lib/editor/follow";
import { packMoves } from "@/lib/media/steady";
import { drawFrame } from "@/lib/render/compositor";
import { applyOps, effectiveTransform, prepareOps, DEFAULT_TRANSFORM, type MediaClip, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { text, video } from "./fixtures";
import { dotted } from "./follow-scene";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx } from "../render/fake-ctx";

type Video = MediaClip & { type: "video" };
const HD = { width: 1920, height: 1080 };
const sizeOf = () => HD;
// A 16:9 project: v1 [c1 0–300], and on the text track x1 60–180 a third of the way across and down.
function doc(change: (d: TimelineDoc) => void = () => {}): TimelineDoc {
  const d = docWithCaptions("long_16x9");
  d.tracks[0].clips = [video("c1", 0, 300)];
  d.tracks[1].clips = [text("x1", 60, 120, { transform: { ...DEFAULT_TRANSFORM, x: 0.3, y: 0.4 } })];
  change(d);
  return d;
}
const c1 = (d: TimelineDoc) => d.tracks[0].clips[0] as Video;

describe("a place in a video's picture and on the frame", () => {
  it("are the same shares when the picture fills the frame", () => {
    expect(frameToPicture(doc(), c1(doc()), HD, 0.3, 0.4)).toEqual({ u: 0.3, v: 0.4 });
    expect(pictureToFrame(doc(), c1(doc()), HD, 0.3, 0.4)).toEqual({ x: 0.3, y: 0.4 });
  });
  it("follow the picture when it is moved and made smaller, and come back the way they went", () => {
    const small = doc((d) => void (d.tracks[0].clips[0].transform = { ...DEFAULT_TRANSFORM, x: 0.75, y: 0.25, scale: 0.5 }));
    // Half size, centred three quarters across: its left edge is half way across the frame.
    expect(pictureToFrame(small, c1(small), HD, 0, 0.5)).toEqual({ x: 0.5, y: 0.25 });
    expect(pictureToFrame(small, c1(small), HD, 1, 1)).toEqual({ x: 1, y: 0.5 });
    const there = pictureToFrame(small, c1(small), HD, 0.2, 0.9);
    const back = frameToPicture(small, c1(small), HD, there.x, there.y);
    expect([back.u, back.v].map((n) => Number(n.toFixed(6)))).toEqual([0.2, 0.9]);
  });
  it("count a taller picture's whole height, where it covers a wide frame", () => {
    // A square picture covering a 16:9 frame is as wide as the frame and taller: its top is above the frame's.
    const square = { width: 1000, height: 1000 };
    expect(pictureToFrame(doc(), c1(doc()), square, 0.5, 0)).toMatchObject({ x: 0.5 });
    expect(pictureToFrame(doc(), c1(doc()), square, 0.5, 0).y).toBeLessThan(0);
  });
  it("count a stretched picture's width: half size and twice as wide for its height is as wide as the frame", () => {
    const stretched = doc((d) => void (d.tracks[0].clips[0].transform = { ...DEFAULT_TRANSFORM, scale: 0.5, stretch: 2 }));
    expect(pictureToFrame(stretched, c1(stretched), HD, 0.75, 0.5)).toEqual({ x: 0.75, y: 0.5 });
    expect(frameToPicture(stretched, c1(stretched), HD, 0.75, 0.5)).toEqual({ u: 0.75, v: 0.5 });
    // Its height is not stretched: half the frame's, about its middle.
    expect(pictureToFrame(stretched, c1(stretched), HD, 0.5, 1)).toEqual({ x: 0.5, y: 0.75 });
  });
  it("are where the compositor draws a place of the file, however the picture is placed, sized, stretched, fitted, cropped or stabilized", () => {
    const moves = Array.from({ length: 300 }, (_, i) => ({ dx: 0.03 - i * 0.0001, dy: -0.02 }));
    const square = { width: 1000, height: 1000 };
    const cases: [string, Partial<MediaClip>, { width: number; height: number }][] = [
      ["as recorded", {}, HD],
      ["moved and smaller", { transform: { ...DEFAULT_TRANSFORM, x: 0.75, y: 0.25, scale: 0.5 } }, HD],
      ["stretched", { transform: { ...DEFAULT_TRANSFORM, scale: 0.5, stretch: 2 } }, HD],
      ["moved, larger and narrowed", { transform: { ...DEFAULT_TRANSFORM, x: 0.4, y: 0.6, scale: 1.3, stretch: 0.6 } }, HD],
      ["fitted inside", { transform: { ...DEFAULT_TRANSFORM, fit: "contain", stretch: 1.5 } }, square],
      ["cropped", { transform: { ...DEFAULT_TRANSFORM, scale: 0.8, stretch: 1.2, crop: { left: 0.2, top: 0.1, right: 0.05, bottom: 0.3 } } }, HD],
      ["stabilized", { in: 12, steady: { from: 0, zoom: 1.2, data: packMoves(moves) }, transform: { ...DEFAULT_TRANSFORM, x: 0.45, scale: 0.7, stretch: 1.4 } }, HD],
    ];
    for (const [name, change, source] of cases) {
      const d = doc((d) => Object.assign(d.tracks[0].clips[0], change));
      const video = c1(d);
      for (const [u, v] of [[0.5, 0.5], [0.3, 0.8], [0.9, 0.15]]) {
        const drawn = drawnAt(d, 90, source, u, v);
        const shown = shownPlace(video, 90, d.fps, u, v);
        const there = pictureToFrame(d, video, source, shown.u, shown.v);
        expect([there.x, there.y].map((n) => Number(n.toFixed(9))), `${name}: ${u}, ${v} on the frame`).toEqual([drawn.x, drawn.y].map((n) => Number(n.toFixed(9))));
        const back = frameToPicture(d, video, source, drawn.x, drawn.y);
        expect([back.u, back.v].map((n) => Number(n.toFixed(9))), `${name}: ${u}, ${v} in the picture`).toEqual([shown.u, shown.v].map((n) => Number(n.toFixed(9))));
      }
    }
  });
});

// Where the compositor draws a place of the video's file (0 to 1 each way) on the frame, in shares of it: the frame
// is drawn on a fake canvas, and its moves, turns and scales are played back up to the call that draws the picture.
function drawnAt(d: TimelineDoc, frame: number, source: { width: number; height: number }, u: number, v: number): { x: number; y: number } {
  const image = { picture: true } as unknown as CanvasImageSource;
  const { ctx, calls } = fakeCtx();
  drawFrame(ctx, d, frame, { resolveSource: () => ({ image, ...source }) });
  let m = [1, 0, 0, 1, 0, 0];
  const kept: number[][] = [];
  for (const [name, ...args] of calls) {
    const [a, b, c, e, f, g] = m;
    const n = args as number[];
    if (name === "save") kept.push(m);
    else if (name === "restore") m = kept.pop()!;
    else if (name === "translate") m = [a, b, c, e, f + a * n[0] + c * n[1], g + b * n[0] + e * n[1]];
    else if (name === "scale") m = [a * n[0], b * n[0], c * n[1], e * n[1], f, g];
    else if (name === "rotate") m = [a * Math.cos(n[0]) + c * Math.sin(n[0]), b * Math.cos(n[0]) + e * Math.sin(n[0]), c * Math.cos(n[0]) - a * Math.sin(n[0]), e * Math.cos(n[0]) - b * Math.sin(n[0]), f, g];
    else if (name === "setTransform" || name === "transform") throw new Error(`${name} is not played back`);
    else if (name === "drawImage" && args[0] === image) {
      // From the part of the file drawn (all of it, or what a crop leaves) to the box it is drawn in.
      const [sx, sy, sw, sh, dx, dy, dw, dh] = args.length === 5 ? [0, 0, source.width, source.height, ...n.slice(1)] : n.slice(1);
      const lx = dx + ((u * source.width - sx) / sw) * dw;
      const ly = dy + ((v * source.height - sy) / sh) * dh;
      return { x: (a * lx + c * ly + f) / d.width, y: (b * lx + e * ly + g) / d.height };
    }
  }
  throw new Error("the picture was not drawn");
}

describe("a place in a video's file and in its picture as drawn", () => {
  it("are the same place for a video drawn as recorded", () => {
    expect(shownPlace(c1(doc()), 90, 30, 0.3, 0.4)).toEqual({ u: 0.3, v: 0.4 });
    expect(filePlace(c1(doc()), 90, 30, 0.3, 0.4)).toEqual({ u: 0.3, v: 0.4 });
  });
  it("differ for a stabilized video by that frame's move and the enlargement, about the middle, and come back the way they went", () => {
    // The file's frames 40 to 49 are moved 3% across; the ten after, 2% up. The clip starts ten frames into its file.
    const moves = Array.from({ length: 20 }, (_, i) => (i < 10 ? { dx: 0.03, dy: 0 } : { dx: 0, dy: -0.02 }));
    const steadied = doc((d) => Object.assign(d.tracks[0].clips[0], { in: 10, steady: { from: 40, zoom: 1.2, data: packMoves(moves) } }));
    const close = (place: { u: number; v: number }) => [place.u, place.v].map((n) => Number(n.toFixed(6)));
    // Frame 30 of the project shows the file's frame 40: the middle goes 3% across, and a place off the middle 20% further off.
    expect(close(shownPlace(c1(steadied), 30, 30, 0.5, 0.5))).toEqual([0.53, 0.5]);
    expect(close(shownPlace(c1(steadied), 30, 30, 0.75, 0.25))).toEqual([0.83, 0.2]);
    expect(close(shownPlace(c1(steadied), 45, 30, 0.5, 0.5))).toEqual([0.5, 0.48]);
    // A frame the moves do not reach is only enlarged.
    expect(close(shownPlace(c1(steadied), 200, 30, 0.75, 0.5))).toEqual([0.8, 0.5]);
    const there = shownPlace(c1(steadied), 45, 30, 0.2, 0.9);
    expect(close(filePlace(c1(steadied), 45, 30, there.u, there.v))).toEqual([0.2, 0.9]);
  });
});

describe("what following comes to", () => {
  it("is the video under the clip at the playhead, where the clip's middle is in its picture, for as long as both last", () => {
    const plan = followPlan(doc(), "x1", 90, sizeOf);
    expect(plan).toMatchObject({ ok: true, from: 60, to: 180, at: 90, u: 0.3, v: 0.4 });
    expect(plan.ok && [plan.video.id, plan.follower.id]).toEqual(["c1", "x1"]);
    // A video that ends sooner ends the stretch.
    const short = followPlan(doc((d) => void (d.tracks[0].clips[0].duration = 120)), "x1", 90, sizeOf);
    expect(short).toMatchObject({ from: 60, to: 120 });
  });
  it("takes the nearest video under it, and one over it only when there is none under", () => {
    const two = doc((d) => {
      d.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [video("c2", 0, 300)] });
    });
    expect(followPlan(two, "x1", 90, sizeOf)).toMatchObject({ video: { id: "c2" } });
    // The overlay's picture is small and elsewhere: the clip's middle is not in it, so the video under that is taken.
    two.tracks[1].clips[0].transform = { ...DEFAULT_TRANSFORM, x: 0.85, y: 0.85, scale: 0.2 };
    expect(followPlan(two, "x1", 90, sizeOf)).toMatchObject({ video: { id: "c1" } });
    two.tracks[1].hidden = true;
    two.tracks[1].clips[0].transform = { ...DEFAULT_TRANSFORM };
    expect(followPlan(two, "x1", 90, sizeOf)).toMatchObject({ video: { id: "c1" } });
  });
  it("uses the clip's place at the playhead when it already moves", () => {
    const moving = doc((d) => void ((d.tracks[1].clips[0] as { keyframes?: unknown }).keyframes = { x: [{ at: 0, value: 0.2 }, { at: 100, value: 0.7 }] }));
    const plan = followPlan(moving, "x1", 110, sizeOf);
    expect(plan.ok && plan.u).toBeCloseTo(0.45, 6); // half way along
  });
  it("is refused for a clip that cannot follow, with nothing to follow, or over a video that turns or moves", () => {
    expect(followPlan(doc(), "c1", 90, sizeOf)).toEqual({ ok: false, why: "not-a-follower" });
    expect(followPlan(doc(), "gone", 90, sizeOf)).toEqual({ ok: false, why: "not-a-follower" });
    expect(followPlan(doc(), "x1", 10, sizeOf)).toEqual({ ok: false, why: "not-a-follower" }); // the playhead is not on it
    expect(followPlan(doc((d) => void (d.tracks[1].locked = true)), "x1", 90, sizeOf)).toEqual({ ok: false, why: "locked" });
    expect(followPlan(doc((d) => void (d.tracks[0].clips = [])), "x1", 90, sizeOf)).toEqual({ ok: false, why: "no-video" });
    expect(followPlan(doc((d) => void ((d.tracks[0].clips[0] as MediaClip).speed = -1)), "x1", 90, sizeOf)).toEqual({ ok: false, why: "no-video" });
    expect(followPlan(doc((d) => void (d.tracks[0].clips[0].transform.rotation = 10)), "x1", 90, sizeOf)).toEqual({ ok: false, why: "turned" });
    expect(followPlan(doc((d) => void ((d.tracks[0].clips[0] as { keyframes?: unknown }).keyframes = { scale: [{ at: 0, value: 1 }, { at: 30, value: 2 }] })), "x1", 90, sizeOf)).toEqual({ ok: false, why: "turned" });
    const long = doc((d) => {
      d.tracks[0].clips[0].duration = 2000;
      d.tracks[1].clips[0].duration = FOLLOW_MAX_SECONDS * 30 + 1;
    });
    expect(followPlan(long, "x1", 90, sizeOf)).toEqual({ ok: false, why: "too-long" });
  });
});

describe("the edit that makes a clip follow", () => {
  const x1 = { id: "x1", start: 60, duration: 120 };
  it("gives it x and y keyframes counted from its own start, only where the path turns", () => {
    // Straight across for 60 frames, then straight down for 59.
    const found = Array.from({ length: 120 }, (_, i) => ({ frame: 60 + i, x: i <= 60 ? 0.2 + i * 0.005 : 0.5, y: i <= 60 ? 0.4 : 0.4 + (i - 60) * 0.005 }));
    const [op] = followOps(x1, found);
    const keys = (op as unknown as { patch: { keyframes: { x: { at: number; value: number }[]; y: { at: number; value: number }[] } } }).patch.keyframes;
    // Its ends as found, and the corner at frame 60, rounded a little by the evening-out: a keyframe just each side of it.
    expect([keys.x[0], keys.x.at(-1), keys.y[0], keys.y.at(-1)]).toEqual([{ at: 0, value: 0.2 }, { at: 119, value: 0.5 }, { at: 0, value: 0.4 }, { at: 119, value: 0.695 }]);
    expect(keys.x.length).toBeLessThanOrEqual(5);
    expect(keys.x.slice(1, -1).every((k) => Math.abs(k.at - 60) <= 3)).toBe(true);
    expect(keys.x.map((k) => k.at)).toEqual(keys.y.map((k) => k.at));
    const d = doc();
    const after = applyOps(d, prepareOps([op])).doc;
    expect((after.tracks[1].clips[0] as { keyframes: { x: unknown[] } }).keyframes.x).toHaveLength(keys.x.length);
  });
  it("counts a frame once, leaves out frames the clip is not on, and never gives more keyframes than a clip may hold", () => {
    const twice = followOps(x1, [{ frame: 60, x: 0.1, y: 0.1 }, { frame: 60.2, x: 0.9, y: 0.9 }, { frame: 100, x: 0.3, y: 0.2 }, { frame: 20, x: 0, y: 0 }, { frame: 180, x: 1, y: 1 }]);
    expect((twice[0] as unknown as { patch: { keyframes: { x: unknown[] } } }).patch.keyframes.x).toEqual([{ at: 0, value: 0.1 }, { at: 40, value: 0.3 }]);
    const wild = Array.from({ length: 900 }, (_, i) => ({ frame: i, x: 0.5 + 0.4 * Math.sin(i * 1.3), y: 0.5 + 0.4 * Math.cos(i * 2.1) }));
    const many = followOps({ id: "x1", start: 0, duration: 900 }, wild);
    expect((many[0] as unknown as { patch: { keyframes: { x: unknown[] } } }).patch.keyframes.x.length).toBeLessThanOrEqual(100);
  });
  it("is nothing with fewer than two frames to go by", () => {
    expect(followOps(x1, [])).toEqual([]);
    expect(followOps(x1, [{ frame: 70, x: 0.5, y: 0.5 }])).toEqual([]);
  });
});

describe("the two ends of a clip, followed for its size and turn", () => {
  // Every letter 60 project pixels wide: "hi" is 120 across and one line of 64-pixel text high.
  const sizer: Sizer = { source: () => HD, measure: (_clip, line) => line.length * 60 };
  const planOf = (d: TimelineDoc, playhead = 90) => {
    const plan = followPlan(d, "x1", playhead, sizeOf);
    if (!plan.ok) throw new Error(plan.why);
    return plan;
  };
  const close = (ends: { a: { u: number; v: number }; b: { u: number; v: number } } | null) => ends && [ends.a.u, ends.a.v, ends.b.u, ends.b.v].map((n) => Number(n.toFixed(4)));
  // How far a place found is from the middle of the pattern it should be on, in the small frame's pixels.
  const off = (found: { x: number; y: number }, pattern: { x: number; y: number }) => Math.max(Math.abs(found.x - pattern.x), Math.abs(found.y - pattern.y));
  it("are the middles of the two short sides of its box, as places in the video's picture", () => {
    // The title's middle is at (576, 432) of 1920 × 1080; its box reaches 60 pixels each way across.
    const ends = followEnds(doc(), planOf(doc()), sizer, HD)!;
    expect(close(ends)).toEqual([(576 - 60) / 1920, 0.4, (576 + 60) / 1920, 0.4].map((n) => Number(n.toFixed(4))));
    // And how far the box reaches to each side of the line between them: half the height of its one line of text.
    expect([ends.reach!.u, Number((ends.reach!.v * 1080).toFixed(3))]).toEqual([0, (64 * 1.2) / 2]);
  });
  it("go with its size and its turn, and for a box taller than wide are its top and bottom", () => {
    const turned = doc((d) => void (d.tracks[1].clips[0].transform = { ...DEFAULT_TRANSFORM, x: 0.5, y: 0.5, scale: 2, rotation: 90 }));
    // Twice the size and a quarter turn clockwise: the left end is now straight above the middle, 120 pixels up.
    expect(close(followEnds(turned, planOf(turned), sizer, HD))).toEqual([0.5, Number(((540 - 120) / 1080).toFixed(4)), 0.5, Number(((540 + 120) / 1080).toFixed(4))]);
    const tall = doc((d) => void (d.tracks[1].clips = [{ id: "x1", type: "shape", shape: "rect", start: 60, duration: 120, transform: { ...DEFAULT_TRANSFORM }, width: 100, height: 540, stroke: null, strokeWidth: 1, dash: "solid", fill: "#ffffff" } as never]));
    const ends = followEnds(tall, planOf(tall), sizer, HD)!;
    expect([ends.a.u, ends.b.u].map((n) => Number(n.toFixed(4)))).toEqual([0.5, 0.5]);
    expect(ends.b.v - ends.a.v).toBeCloseTo(0.5, 4);
  });
  it("are pulled in to lie in the video's picture, about their own middle", () => {
    // The video is a small picture at the right; the title's box reaches past its left edge.
    const small = doc((d) => {
      d.tracks[0].clips[0].transform = { ...DEFAULT_TRANSFORM, x: 0.75, y: 0.5, scale: 0.25 };
      d.tracks[1].clips[0].transform = { ...DEFAULT_TRANSFORM, x: 0.64, y: 0.5 };
    });
    const ends = followEnds(small, planOf(small), sizer, HD)!;
    expect(ends.a.u).toBeCloseTo(0, 6); // the picture's left edge is at 0.625 of the frame; the box's own at 0.609
    expect((ends.a.u + ends.b.u) / 2).toBeCloseTo((0.64 - 0.625) / 0.25, 6);
    expect(ends.b.u).toBeLessThan(1);
  });
  it("are read at a larger size when the clip is small, as large as keeps them well apart, up to a most", () => {
    const wide = { a: { u: 0.3, v: 0.5 }, b: { u: 0.7, v: 0.5 } };
    expect(pairSide(wide, HD)).toBe(FOLLOW_SIDE);
    const small = { a: { u: 0.25, v: 0.5 }, b: { u: 0.5, v: 0.5 } }; // a quarter of the width: 68 pixels of 272
    expect(pairSide(small, HD)).toBe(272);
    expect(pairSide({ a: { u: 0.5, v: 0.5 }, b: { u: 0.55, v: 0.5 } }, HD)).toBe(PAIR_SIDE_MOST);
    expect(pairSide(small, null)).toBe(FOLLOW_SIDE); // a picture of unknown size is read as usual
    // An upright picture's longer side is its height: the same share of the width is fewer pixels.
    expect(pairSide(small, { width: 1080, height: 1920 })).toBe(484);
  });
  it("are far enough apart when, each pulled in by the reach of the square followed, they are still the least apart", () => {
    // 44 pixels apart: twenty-four once each is ten pixels in.
    expect(pairFits({ a: { u: 0.4, v: 0.5 }, b: { u: 0.6, v: 0.5 } }, 221, 101)).toBe(true);
    expect(pairFits({ a: { u: 0.4, v: 0.5 }, b: { u: 0.59, v: 0.5 } }, 221, 101)).toBe(false);
  });
  it("are followed, near each end, at the place with the most to hold on to", () => {
    // A box from 50 to 200 across the small frame, 20 pixels to each side of its middle line at 72. Near its left end
    // there is a pattern 24 pixels in and 6 above the line; near its right, one 30 in and 8 below.
    const ends = { a: { u: 50 / 255, v: 72 / 143 }, b: { u: 200 / 255, v: 72 / 143 }, reach: { u: 0, v: 20 / 143 } };
    const start = pairStart(dotted([{ x: 74, y: 66 }, { x: 170, y: 80 }]), ends);
    if (typeof start === "string") throw new Error(start);
    expect(off(start.a, { x: 74, y: 66 })).toBeLessThanOrEqual(3);
    expect(off(start.b, { x: 170, y: 80 })).toBeLessThanOrEqual(3);
  });
  it("stay within the box: a pattern outside it, or past a third of the way in, is not taken", () => {
    const ends = { a: { u: 50 / 255, v: 72 / 143 }, b: { u: 200 / 255, v: 72 / 143 }, reach: { u: 0, v: 20 / 143 } };
    // Left: a pattern that sticks out of the box's top edge (at 52), with a stronger one in the box's middle, too far
    // in to count. Right: one on the line.
    const start = pairStart(dotted([{ x: 70, y: 50 }, { x: 180, y: 72 }, { x: 125, y: 72 }]), ends);
    if (typeof start === "string") throw new Error(start);
    // The square followed is ten pixels each way and stays inside the box's twenty: its middle is no higher than 62.
    expect([Math.abs(start.a.x - 70) <= 3, Math.round(start.a.y)]).toEqual([true, 62]);
    expect(off(start.b, { x: 180, y: 72 })).toBeLessThanOrEqual(3);
  });
  it("are refused when too near each other, and found bare when an end has nothing to hold on to", () => {
    const frame = dotted([{ x: 74, y: 72 }]);
    expect(pairStart(frame, { a: { u: 60 / 255, v: 0.5 }, b: { u: 100 / 255, v: 0.5 } })).toBe("small");
    expect(pairStart(frame, { a: { u: 50 / 255, v: 72 / 143 }, b: { u: 200 / 255, v: 72 / 143 } })).toBe("bare");
    expect(pairStart(dotted([]), { a: { u: 50 / 255, v: 72 / 143 }, b: { u: 200 / 255, v: 72 / 143 } })).toBe("bare");
  });
  it("with no thickness given, are looked for along the line between them only", () => {
    const start = pairStart(dotted([{ x: 74, y: 72 }, { x: 170, y: 72 }, { x: 60, y: 60 }]), { a: { u: 50 / 255, v: 72 / 143 }, b: { u: 200 / 255, v: 72 / 143 } });
    if (typeof start === "string") throw new Error(start);
    expect([Math.round(start.a.y), Math.round(start.b.y)]).toEqual([72, 72]);
    expect([Math.abs(start.a.x - 74) <= 3, Math.abs(start.b.x - 170) <= 3]).toEqual([true, true]);
  });
});

describe("how a clip grows and turns with its two ends", () => {
  const base = { scale: 0.5, rotation: 10 };
  const ends = (frame: number, length: number, degrees: number) => {
    const turn = (degrees * Math.PI) / 180;
    return { frame, a: { x: 100, y: 100 }, b: { x: 100 + length * Math.cos(turn), y: 100 + length * Math.sin(turn) } };
  };
  it("is its own size and turn at the playhead's frame, larger as they part, and turned as the line between them turns", () => {
    const turns = turnsOf(base, 11, [ends(10, 80, -5), ends(11, 100, 0), ends(12, 150, 20)]);
    expect(turns.map((t) => [t.frame, Number(t.scale.toFixed(6)), Number(t.rotation.toFixed(6))])).toEqual([[10, 0.4, 5], [11, 0.5, 10], [12, 0.75, 30]]);
  });
  it("keeps turning the same way past half a turn, where the angle itself jumps", () => {
    const round = Array.from({ length: 40 }, (_, i) => ends(i, 100, i * 10)); // a whole turn and more
    const turns = turnsOf({ scale: 1, rotation: 0 }, 0, round);
    expect(turns.map((t) => Math.round(t.rotation))).toEqual(round.map((_, i) => i * 10));
    const back = turnsOf({ scale: 1, rotation: 0 }, 39, round);
    expect(Math.round(back[0].rotation)).toBe(-390);
  });
  it("is nothing when the playhead's frame is not among them", () => {
    expect(turnsOf(base, 50, [ends(10, 80, 0), ends(11, 100, 0)])).toEqual([]);
  });
});

describe("the edit that makes a clip follow, with its size and turn", () => {
  const x1 = { id: "x1", start: 60, duration: 120 };
  type Keys = { x: { at: number; value: number }[]; y: { at: number; value: number }[]; scale?: { at: number; value: number }[]; rotation?: { at: number; value: number }[] };
  const keysOf = (ops: ReturnType<typeof followOps>) => (ops[0] as unknown as { patch: { keyframes: Keys } }).patch.keyframes;
  const found = Array.from({ length: 120 }, (_, i) => ({ frame: 60 + i, x: 0.2 + i * 0.004, y: 0.4 }));
  it("leaves size and turn out unless they are given, and adds their keyframes beside x and y when they are", () => {
    expect(Object.keys(keysOf(followOps(x1, found)))).toEqual(["x", "y"]);
    // It grows steadily from 1 to 2 and turns steadily through 30 degrees.
    const turns = found.map(({ frame }, i) => ({ frame, scale: 1 + i / 119, rotation: (i * 30) / 119 }));
    const keys = keysOf(followOps(x1, found, turns));
    expect(Object.keys(keys)).toEqual(["x", "y", "scale", "rotation"]);
    // A steady change is two keyframes, the ends as found.
    expect(keys.scale).toEqual([{ at: 0, value: 1 }, { at: 119, value: 2 }]);
    expect(keys.rotation).toEqual([{ at: 0, value: 0 }, { at: 119, value: 30 }]);
    const after = applyOps(doc(), prepareOps(followOps(x1, found, turns))).doc;
    expect(Object.keys((after.tracks[1].clips[0] as { keyframes: object }).keyframes)).toEqual(["x", "y", "scale", "rotation"]);
  });
  it("evens size and turn out more than position: a tremble in them is all but gone, a steady change stays", () => {
    // The true size grows from 1 to 1.5; each frame's reading of it is up to 3% off, a different way each frame.
    const tremble = (i: number) => 0.03 * Math.sin(i * 2.4) + 0.02 * Math.sin(i * 0.9 + 1);
    const turns = found.map(({ frame }, i) => ({ frame, scale: (1 + (0.5 * i) / 119) * (1 + tremble(i)), rotation: 5 * tremble(i) * 30 }));
    const keys = keysOf(followOps(x1, found, turns));
    const value = (list: { at: number; value: number }[], at: number) => {
      const after = list.findIndex((k) => k.at >= at);
      const [a, b] = [list[Math.max(0, after - 1)], list[after]];
      return b.at === a.at ? a.value : a.value + ((b.value - a.value) * (at - a.at)) / (b.at - a.at);
    };
    // From 5% off at the worst: a few thousandths in the middle, and little over 1% at the two ends, where there
    // are frames on one side only to even it out with.
    const off = Array.from({ length: 120 }, (_, i) => Math.abs(value(keys.scale!, i) / (1 + (0.5 * i) / 119) - 1));
    expect(Math.max(...off.slice(6, -6))).toBeLessThan(0.004);
    expect(Math.max(...off)).toBeLessThan(0.015);
    expect(Math.max(...Array.from({ length: 120 }, (_, i) => Math.abs(value(keys.rotation!, i))))).toBeLessThan(2); // from 7.5 degrees
    expect(keys.scale!.length).toBeLessThanOrEqual(100);
    expect(keys.scale!.map((k) => k.at)).toEqual(keys.rotation!.map((k) => k.at));
  });
  it("gives size and turn only where they were found, and none with fewer than two frames of them", () => {
    const some = [{ frame: 100, scale: 1, rotation: 0 }, { frame: 101, scale: 1.2, rotation: 3 }, { frame: 300, scale: 9, rotation: 9 }];
    const keys = keysOf(followOps(x1, found, some));
    expect([keys.scale, keys.rotation]).toEqual([[{ at: 40, value: 1 }, { at: 41, value: 1.2 }], [{ at: 40, value: 0 }, { at: 41, value: 3 }]]);
    expect(Object.keys(keysOf(followOps(x1, found, [some[0]])))).toEqual(["x", "y"]);
    const many = Array.from({ length: 900 }, (_, i) => ({ frame: i, scale: 1.5 + Math.sin(i * 1.3), rotation: 40 * Math.cos(i * 2.1) }));
    const wild = keysOf(followOps({ id: "x1", start: 0, duration: 900 }, many.map(({ frame }) => ({ frame, x: 0.5, y: 0.5 })), many));
    expect(wild.scale!.length).toBeLessThanOrEqual(100);
    expect(wild.scale!.every((k) => k.value > 0)).toBe(true);
  });
});

describe("staying on the background as the camera moves", () => {
  const planOf = (d: TimelineDoc, playhead = 90) => {
    const plan = followPlan(d, "x1", playhead, sizeOf);
    if (!plan.ok) throw new Error(plan.why);
    return plan;
  };
  // The camera carries the picture 0.1% of its width across each frame, and half that up, from frame 60 on.
  const path = Array.from({ length: 120 }, (_, i) => ({ frame: 60 + i, dx: 0.3 + i * 0.001, dy: -i * 0.0005 }));
  const at = (places: { frame: number; x: number; y: number }[], frame: number) => {
    const place = places.find((p) => p.frame === frame)!;
    return [Number(place.x.toFixed(6)), Number(place.y.toFixed(6))];
  };
  it("the clip stays where it was put at the playhead, and moves from there as the picture does", () => {
    const places = stuckPlaces(doc(), planOf(doc()), HD, 30, path, 1);
    expect(places).toHaveLength(120);
    expect(at(places, 90)).toEqual([0.3, 0.4]);
    expect(at(places, 60)).toEqual([0.27, 0.415]); // thirty frames before: 3% back across, 1.5% down
    expect(at(places, 179)).toEqual([0.389, 0.3555]);
  });
  it("moves by that times its depth: half as far for something far off, further for something near", () => {
    expect(at(stuckPlaces(doc(), planOf(doc()), HD, 30, path, 0.5), 179)).toEqual([0.3445, 0.37775]);
    expect(at(stuckPlaces(doc(), planOf(doc()), HD, 30, path, 2), 179)).toEqual([0.478, 0.311]);
  });
  it("counts the move in the video's picture as drawn: less on the frame for a picture drawn small", () => {
    const small = doc((d) => {
      d.tracks[0].clips[0].transform = { ...DEFAULT_TRANSFORM, x: 0.5, y: 0.5, scale: 0.5 };
      d.tracks[1].clips[0].transform = { ...DEFAULT_TRANSFORM, x: 0.5, y: 0.5 };
    });
    expect(at(stuckPlaces(small, planOf(small), HD, 30, path, 1), 179)).toEqual([0.5445, 0.47775]);
    // Half size and twice as wide for its height: as wide as the frame, so it goes as far across as the picture does.
    const stretched = doc((d) => {
      d.tracks[0].clips[0].transform = { ...DEFAULT_TRANSFORM, scale: 0.5, stretch: 2 };
      d.tracks[1].clips[0].transform = { ...DEFAULT_TRANSFORM, x: 0.5, y: 0.5 };
    });
    expect(at(stuckPlaces(stretched, planOf(stretched), HD, 30, path, 1), 179)).toEqual([0.589, 0.47775]);
  });
  it("over a stabilized video, it follows the background where that is drawn: where the steadying undoes the camera's move, it stays put", () => {
    // The moves that take this very path out, from the file's frame 60 on.
    const moves = path.map((p) => ({ dx: -(p.dx - path[30].dx), dy: -(p.dy - path[30].dy) }));
    const steadied = doc((d) => Object.assign(d.tracks[0].clips[0], { steady: { from: 60, zoom: 1, data: packMoves(moves) } }));
    const places = stuckPlaces(steadied, planOf(steadied), HD, 30, path, 1);
    expect(Math.max(...places.map((p) => Math.hypot(p.x - 0.3, p.y - 0.4)))).toBeLessThan(0.0002); // the moves are kept to a twentieth of a thousandth
  });
  it("is nothing when the playhead's frame is not in the path", () => {
    expect(stuckPlaces(doc(), planOf(doc()), HD, 30, path.slice(40), 1)).toEqual([]);
  });
  it("its keyframes keep every jolt of the camera when asked not to even the path out, and keep closer to it", () => {
    // A hand's shake: a different way every frame, up to 0.4% of the frame.
    const shaky = Array.from({ length: 60 }, (_, i) => ({ frame: 60 + i, x: 0.3 + 0.004 * Math.sin(i * 1.9), y: 0.4 + 0.003 * Math.cos(i * 2.6) }));
    const x1 = { id: "x1", start: 60, duration: 120 };
    const keysOf = (ops: ReturnType<typeof followOps>) => (ops[0] as unknown as { patch: { keyframes: { x: { at: number; value: number }[] } } }).patch.keyframes.x;
    const valueAt = (list: { at: number; value: number }[], frame: number) => {
      const after = list.findIndex((k) => k.at >= frame);
      const [a, b] = [list[Math.max(0, after - 1)], list[after]];
      return b.at === a.at ? a.value : a.value + ((b.value - a.value) * (frame - a.at)) / (b.at - a.at);
    };
    const off = (keys: { at: number; value: number }[]) => Math.max(...shaky.map((p, i) => Math.abs(valueAt(keys, i) - p.x)));
    // As Follow evens a path out, the shake is mostly gone: a clip on it would not shake with the picture.
    expect(off(keysOf(followOps(x1, shaky)))).toBeGreaterThan(0.002);
    const kept = keysOf(followOps(x1, shaky, [], { smooth: 0, tolerance: STICK_TOLERANCE }));
    expect(off(kept)).toBeLessThanOrEqual(STICK_TOLERANCE + 0.00006); // each value is kept to four places
    expect(kept.length).toBeLessThanOrEqual(100);
  });
});

// What Follow and Stick to the background leave in the project is nothing of their own: ordinary keyframes, set by
// one ordinary update_clip, which an AI agent or a person could have written by hand. These four are the examples
// the lane's notes give (notes/track.md), word for word.
describe("what following writes, as ops anyone could write", () => {
  const FOLLOW: OpInput = { op: "update_clip", clipId: "x1", patch: { keyframes: { x: [{ at: 0, value: 0.2 }, { at: 60, value: 0.5 }, { at: 119, value: 0.5 }], y: [{ at: 0, value: 0.4 }, { at: 60, value: 0.4 }, { at: 119, value: 0.695 }] } } };
  const FOLLOW_SIZE_AND_TURN: OpInput = { op: "update_clip", clipId: "x1", patch: { keyframes: { x: [{ at: 0, value: 0.523 }, { at: 119, value: 0.6775 }], y: [{ at: 0, value: 0.5727 }, { at: 119, value: 0.746 }], scale: [{ at: 0, value: 0.9013 }, { at: 119, value: 1.1028 }], rotation: [{ at: 0, value: -4.72 }, { at: 119, value: 3.89 }] } } };
  const STICK: OpInput = { op: "update_clip", clipId: "x1", patch: { keyframes: { x: [{ at: 0, value: 0.596 }, { at: 40, value: 0.5533 }, { at: 119, value: 0.4691 }], y: [{ at: 0, value: 0.6661 }, { at: 40, value: 0.6407 }, { at: 119, value: 0.5905 }] } } };
  const STOP_FOLLOWING: OpInput = { op: "update_clip", clipId: "x1", patch: { keyframes: { x: [], y: [], scale: [], rotation: [] } } };
  const x1 = (d: TimelineDoc) => d.tracks[1].clips[0];
  const run = (d: TimelineDoc, op: OpInput) => applyOps(d, prepareOps([op]));

  it("position keyframes move the clip, counted from its own first frame", () => {
    const after = run(doc(), FOLLOW).doc;
    expect([effectiveTransform(x1(after), 60), effectiveTransform(x1(after), 90), effectiveTransform(x1(after), 179)].map((t) => [t.x, Number(t.y.toFixed(4))])).toEqual([[0.2, 0.4], [0.35, 0.4], [0.5, 0.695]]);
  });
  it("scale and rotation keyframes beside them make it grow and turn", () => {
    const after = run(doc(), FOLLOW_SIZE_AND_TURN).doc;
    const [first, last] = [effectiveTransform(x1(after), 60), effectiveTransform(x1(after), 179)];
    expect([first.scale, first.rotation, last.scale, last.rotation]).toEqual([0.9013, -4.72, 1.1028, 3.89]);
  });
  it("a path of the camera's own is the same kind of thing", () => {
    const after = run(doc(), STICK).doc;
    expect(effectiveTransform(x1(after), 100).x).toBeCloseTo(0.5533, 6);
  });
  it("empty lists take the following off again, and each of these undoes to what was there before", () => {
    const followed = run(doc(), FOLLOW_SIZE_AND_TURN);
    const stopped = run(followed.doc, STOP_FOLLOWING);
    expect(effectiveTransform(x1(stopped.doc), 179)).toBe(x1(stopped.doc).transform); // nothing is keyed any more
    const back = applyOps(stopped.doc, JSON.parse(JSON.stringify(stopped.inverse))).doc;
    expect(effectiveTransform(x1(back), 179).rotation).toBe(3.89);
    // An undo of the first following leaves the four lists empty, which is a clip that is not keyed.
    const unfollowed = applyOps(followed.doc, JSON.parse(JSON.stringify(followed.inverse))).doc;
    expect(effectiveTransform(x1(unfollowed), 179)).toBe(x1(unfollowed).transform);
    expect(x1(unfollowed).transform).toEqual(x1(doc()).transform);
  });
});
