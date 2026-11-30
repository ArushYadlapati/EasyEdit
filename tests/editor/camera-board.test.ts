import { describe, expect, it } from "vitest";
import { arrowGripOps } from "@/lib/editor/arrow-drag";
import { boardPlace, placedUnderCamera, unCamera } from "@/lib/editor/camera";
import { beginCanvasDrag, resolveCanvasDrag, type CanvasDragInput } from "@/lib/editor/canvas-drag";
import { canvasItems, corners, hitTest, type CanvasItem } from "@/lib/editor/canvas-geometry";
import type { Sizer } from "@/lib/editor/clip-box";
import { drawnGeometry, placeShape } from "@/lib/editor/shape-draw";
import type { Point } from "@/lib/editor/board";
import { findClip } from "@/lib/editor/store";
import { applyTo, multiply, placement } from "@/lib/render/affine";
import {
  DEFAULT_TRANSFORM, applyOps, cameraMatrix, cameraView, createEmptyDoc, effectiveTransform, newShapeClip, prepareOps,
  type CameraClip, type Clip, type OpInput, type ShapeClip, type TimelineDoc, type Transform,
} from "@/lib/timeline";
import { arrowEnds } from "@/lib/timeline/shapes";

// The board under a camera: each clip's box sits on its picture where the camera draws it, a press picks what is seen
// there, and a drag moves, turns, sizes and crops the clip so its picture follows the pointer.

// A 1920 × 1080 project. Every picture is a 200 × 100 source, fitted inside the frame (1920 × 960 at scale 1).
const sizer: Sizer = { source: () => ({ width: 200, height: 100 }), measure: (clip, s) => (s.length * clip.style.fontSize) / 2 };
const W = 1920;
const H = 1080;

const picture = (id: string, x: number, y: number, extra: Record<string, unknown> = {}): Clip =>
  ({ id, type: "image", assetId: "p", start: 0, duration: 60, in: 0, speed: 1, volume: 1, transform: { ...DEFAULT_TRANSFORM, x, y, scale: 0.2, fit: "contain" }, ...extra }) as Clip;
const camera = (transform: Partial<Transform> = {}, extra: Partial<CameraClip> = {}): Clip =>
  ({ id: "k1", type: "camera", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM, ...transform }, ...extra }) as Clip;
const track = (id: string, kind: "video" | "overlay" | "shape" | "text", clips: Clip[], extra: Record<string, unknown> = {}) => ({ id, kind, name: id, muted: false, hidden: false, locked: false, clips, ...extra });

// Three pictures at depths 0, 1 and 2, each on a track of its own, a shape at depth 1, and a camera in front of them.
// cam: the camera (null for none). The tracks, back to front: far, mid, near, box, cam.
function scene(cam: Clip | null = camera({ x: 0.6, y: 0.45, scale: 1.5, rotation: 10 }), camExtra: Record<string, unknown> = {}): TimelineDoc {
  const doc = createEmptyDoc("long_16x9");
  const box = { ...newShapeClip("rect", { start: 0, duration: 60, x: 0.3, y: 0.7, width: 200, height: 120 }, { width: W, height: H }), id: "box", fill: "#ff0000" } as ShapeClip;
  doc.tracks = [
    track("far", "video", [picture("pin", 0.25, 0.3, { depth: 0 })]),
    track("mid", "overlay", [picture("mid", 0.45, 0.5)]),
    track("near", "overlay", [picture("near", 0.7, 0.55, { depth: 2 })]),
    track("box", "shape", [box]),
    track("cam", "overlay", cam ? [cam] : [], camExtra),
  ] as never;
  return doc;
}
const itemOf = (doc: TimelineDoc, id: string, frame = 10): CanvasItem => canvasItems(doc, frame, sizer).find((i) => i.clipId === id)!;
const run = (doc: TimelineDoc, ops: OpInput[]) => applyOps(doc, prepareOps(ops)).doc;
// A drag keeps the clip's own place to 4 places of a share of the frame, as it always has: 0.19 px on this frame, which
// a camera's zoom draws larger (2.25 times at depth 2 here). So a drawn place lands within half a pixel.
const close = (a: Point, b: Point, within = 0.5) => {
  expect(Math.abs(a.x - b.x), `x ${a.x} vs ${b.x}`).toBeLessThan(within);
  expect(Math.abs(a.y - b.y), `y ${a.y} vs ${b.y}`).toBeLessThan(within);
};
const input = (pointer: Point, over: Partial<CanvasDragInput> = {}): CanvasDragInput => ({ pointer, shift: false, crop: false, centre: false, snapping: false, snapPx: 6, ...over });
// The camera's move at a depth, as the compositor works it out.
function lens(doc: TimelineDoc, depth: number, frame = 10) {
  const cam = findClip(doc, "k1")!.clip as CameraClip;
  return cameraMatrix(cameraView(cam, effectiveTransform(cam, frame), frame, doc), depth, doc);
}
// Where a point of a clip's own box is drawn: its own placement on the frame, then the camera's move.
function drawnAt(doc: TimelineDoc, id: string, local: Point, depth: number, frame = 10): Point {
  const own = effectiveTransform(findClip(doc, id)!.clip, frame);
  return applyTo(multiply(lens(doc, depth, frame), placement(own, doc)), local.x, local.y);
}

describe("boxes under a camera", () => {
  it("each clip's box sits on its picture where the camera draws it, moved by its own depth", () => {
    const doc = scene();
    for (const [id, depth] of [["mid", 1], ["near", 2], ["box", 1]] as const) {
      const item = itemOf(doc, id);
      const { left, top, right, bottom } = item.rect;
      const want = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }].map((p) => drawnAt(doc, id, p, depth));
      corners(item).forEach((corner, i) => close(corner, want[i], 1e-6));
      expect(item.camera).toEqual(lens(doc, depth));
    }
  });

  it("one at depth 0 stays where it is, as with no camera, and says no camera moves it", () => {
    expect(itemOf(scene(), "pin")).toEqual(itemOf(scene(null), "pin"));
    expect(itemOf(scene(), "pin").camera).toBeUndefined();
  });

  it("a camera at rest, one not on yet, one on a hidden track and none at all leave every box as it is", () => {
    const plain = canvasItems(scene(null), 10, sizer);
    expect(canvasItems(scene(camera()), 10, sizer)).toEqual(plain);
    expect(canvasItems(scene(camera({ x: 0.7 }, { start: 30, duration: 30 })), 10, sizer)).toEqual(plain);
    expect(canvasItems(scene(camera({ x: 0.7 }), { hidden: true }), 10, sizer)).toEqual(plain);
  });

  it("the boxes follow a keyed move and a shake, frame by frame, as the picture does", () => {
    const doc = scene(camera({}, { keyframes: { x: [{ at: 0, value: 0.5 }, { at: 59, value: 0.6 }], scale: [{ at: 0, value: 1 }, { at: 59, value: 1.4 }] }, shake: { amount: 0.6, speed: 1.5 } }));
    for (const frame of [0, 20, 59]) {
      const item = itemOf(doc, "near", frame);
      close(corners(item)[2], drawnAt(doc, "near", { x: item.rect.right, y: item.rect.bottom }, 2, frame), 1e-6);
    }
    // A pan of 0.1 of the frame and a zoom to 1.4: the near picture, at depth 2, moves twice the pan and grows 1.96 times.
    const still = scene(camera({}, { keyframes: { x: [{ at: 0, value: 0.5 }, { at: 59, value: 0.6 }], scale: [{ at: 0, value: 1 }, { at: 59, value: 1.4 }] } }));
    expect(itemOf(still, "near", 59).sy / itemOf(still, "near", 0).sy).toBeCloseTo(1.96, 6);
    expect(itemOf(still, "mid", 59).sy / itemOf(still, "mid", 0).sy).toBeCloseTo(1.4, 6);
  });

  it("text under a camera is boxed where it is drawn, and so is the typing box (boardPlace)", () => {
    const doc = scene();
    doc.tracks.splice(4, 0, track("words", "text", [{ id: "title", type: "text", text: "hello", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM, x: 0.5, y: 0.2 }, style: { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center" } } as Clip]) as never);
    const item = itemOf(doc, "title");
    const place = boardPlace(doc, findClip(doc, "title")!.clip, 10);
    expect([item.center, item.rotation, item.sy]).toEqual([{ x: place.x * W, y: place.y * H }, place.rotation, place.scale]);
    expect(place).not.toEqual(effectiveTransform(findClip(doc, "title")!.clip, 10));
    const plain = scene(null);
    expect(boardPlace(plain, findClip(plain, "mid")!.clip, 10)).toBe(findClip(plain, "mid")!.clip.transform);
  });
});

describe("picking under a camera", () => {
  it("a press on the picture where it is drawn picks it; one where it would be with no camera does not", () => {
    const doc = scene();
    const items = canvasItems(doc, 10, sizer);
    const seen = drawnAt(doc, "near", { x: 0, y: 0 }, 2);
    expect(hitTest(items, seen)?.clipId).toBe("near");
    const unmoved = { x: 0.7 * W, y: 0.55 * H };
    expect(hitTest(items, unmoved)?.clipId).not.toBe("near");
  });
});

describe("dragging under a camera", () => {
  // A drag of the clip's body, a handle or its turn from grab to pointer, applied: the project after it.
  function dragged(doc: TimelineDoc, id: string, grip: Parameters<typeof beginCanvasDrag>[2], grab: Point, pointer: Point, over: Partial<CanvasDragInput> = {}, at?: number) {
    const items = canvasItems(doc, 10, sizer);
    const drag = beginCanvasDrag(doc, items.find((i) => i.clipId === id)!, grip, grab, undefined, items, [], at);
    const result = resolveCanvasDrag(drag!, input(pointer, over));
    return { doc: run(doc, result.ops), result };
  }

  it("a move takes the picture exactly as far as the pointer, at depth 1 and at depth 2, zoomed and rolled", () => {
    for (const id of ["mid", "near", "box"]) {
      const doc = scene();
      const before = itemOf(doc, id).center;
      const { doc: after } = dragged(doc, id, "body", before, { x: before.x + 120, y: before.y - 45 });
      close(itemOf(after, id).center, { x: before.x + 120, y: before.y - 45 });
    }
  });

  it("with no camera a move is as it always was", () => {
    const doc = scene(null);
    const before = itemOf(doc, "mid").center;
    expect(dragged(doc, "mid", "body", before, { x: before.x + 192, y: before.y }).result.ops).toEqual([{ op: "update_clip", clipId: "mid", patch: { transform: { x: 0.55 } } }]);
  });

  it("Shift holds the axis seen on the frame, and the centre snaps onto the frame's middle where it is drawn", () => {
    const doc = scene();
    const before = itemOf(doc, "mid").center;
    const held = itemOf(dragged(doc, "mid", "body", before, { x: before.x + 80, y: before.y + 30 }, { shift: true }).doc, "mid").center;
    close(held, { x: before.x + 80, y: before.y });
    // Dragged to 3 px off the middle across, it lands on it.
    const near = { x: W / 2 + 3, y: before.y };
    const { doc: snapped, result } = dragged(doc, "mid", "body", before, near, { snapping: true, snapPx: 6 });
    expect(result.guides.x).toBe(W / 2);
    close(itemOf(snapped, "mid").center, { x: W / 2, y: before.y });
  });

  it("a turn adds what the pointer turns, and snaps the turn seen onto a quarter turn, the camera's roll in it", () => {
    const doc = scene();
    const item = itemOf(doc, "mid");
    const c = item.center;
    const quarter = dragged(doc, "mid", "rotate", { x: c.x + 100, y: c.y }, { x: c.x, y: c.y + 100 });
    expect(findClip(quarter.doc, "mid")!.clip.transform.rotation).toBe(90);
    // The camera rolls 10°, so the picture is drawn at −10°: a small turn back to straight snaps the drawn turn to 0.
    expect(item.rotation).toBeCloseTo(-10, 6);
    const a = (12 * Math.PI) / 180;
    const straight = dragged(doc, "mid", "rotate", { x: c.x + 100, y: c.y }, { x: c.x + 100 * Math.cos(a), y: c.y + 100 * Math.sin(a) }, { snapping: true });
    expect(itemOf(straight.doc, "mid").rotation).toBeCloseTo(0, 6);
    expect(findClip(straight.doc, "mid")!.clip.transform.rotation).toBe(10);
  });

  it("a corner sized freely goes where the pointer is, and the corner across from it stays where it is drawn", () => {
    for (const id of ["mid", "near"]) {
      const doc = scene();
      const [nw, , se] = corners(itemOf(doc, id));
      const { doc: after } = dragged(doc, id, "se", se, { x: se.x + 60, y: se.y + 25 }, { shift: true });
      const [nw2, , se2] = corners(itemOf(after, id));
      close(nw2, nw);
      close(se2, { x: se.x + 60, y: se.y + 25 });
    }
  });

  it("a shape sized under a zoom gets its own size, so its picture follows the pointer and its outline keeps its width", () => {
    const doc = scene();
    const [nw, , se] = corners(itemOf(doc, "box"));
    const { doc: after } = dragged(doc, "box", "se", se, { x: se.x + 40, y: se.y + 40 });
    const box = findClip(after, "box")!.clip as ShapeClip;
    expect(box.transform.scale).toBe(1);
    expect(box.strokeWidth).toBe((findClip(doc, "box")!.clip as ShapeClip).strokeWidth);
    const [nw2] = corners(itemOf(after, "box"));
    close(nw2, nw);
  });

  it("a crop cuts the side to where the pointer is, as the picture is drawn", () => {
    const doc = scene();
    const item = itemOf(doc, "near");
    const [, ne, se] = corners(item);
    const east = { x: (ne.x + se.x) / 2, y: (ne.y + se.y) / 2 };
    // 30 px inwards along the clip's own across, as it is drawn.
    const a = (item.rotation * Math.PI) / 180;
    const { doc: after } = dragged(doc, "near", "e", east, { x: east.x - 30 * Math.cos(a), y: east.y - 30 * Math.sin(a) }, { crop: true });
    const [, ne2, se2] = corners(itemOf(after, "near"));
    close({ x: (ne2.x + se2.x) / 2, y: (ne2.y + se2.y) / 2 }, { x: east.x - 30 * Math.cos(a), y: east.y - 30 * Math.sin(a) });
  });

  it("at a playhead frame, a keyframed clip is keyed there with its own place", () => {
    const doc = scene();
    doc.tracks[1].clips = [{ ...doc.tracks[1].clips[0], keyframes: { x: [{ at: 0, value: 0.45 }, { at: 40, value: 0.5 }] } } as Clip];
    const before = itemOf(doc, "mid").center;
    const { doc: after, result } = dragged(doc, "mid", "body", before, { x: before.x + 90, y: before.y }, {}, 10);
    expect(result.ops[0]).toMatchObject({ op: "update_clip", clipId: "mid", patch: { keyframes: { x: [{ at: 0, value: 0.45 }, { at: 10 }, { at: 40, value: 0.5 }] } } });
    close(itemOf(after, "mid").center, { x: before.x + 90, y: before.y });
  });

  it("an arrow's end follows the pointer where the camera draws the arrow", () => {
    const doc = scene();
    const arrow = { ...newShapeClip("arrow", { start: 0, duration: 60, x: 0.5, y: 0.3, width: 300, height: 0 }, { width: W, height: H }), id: "arr" } as ShapeClip;
    doc.tracks[3].clips = [...doc.tracks[3].clips, arrow];
    const item = itemOf(doc, "arr");
    const pointer = { x: 1200, y: 200 };
    const after = run(doc, arrowGripOps(arrow, "tip", unCamera(item.camera!, pointer)!, { width: W, height: H }, false));
    const moved = findClip(after, "arr")!.clip as ShapeClip;
    const tip = arrowEnds(moved, { width: W, height: H }).tip;
    close(applyTo(itemOf(after, "arr").camera!, tip.x, tip.y), pointer, 0.5);
  });

  it("with Shift, an arrow's end keeps the line seen on the frame to 15° steps, the camera's roll in it", () => {
    const doc = scene();
    const arrow = { ...newShapeClip("arrow", { start: 0, duration: 60, x: 0.5, y: 0.3, width: 300, height: 0 }, { width: W, height: H }), id: "arr" } as ShapeClip;
    doc.tracks[3].clips = [...doc.tracks[3].clips, arrow];
    const frame = { width: W, height: H };
    const m = itemOf(doc, "arr").camera!;
    const turn = Math.atan2(m.b, m.a);
    const after = run(doc, arrowGripOps(arrow, "tip", unCamera(m, { x: 1250, y: 230 })!, frame, true, turn));
    const { tail, tip } = arrowEnds(findClip(after, "arr")!.clip as ShapeClip, frame);
    const [a, b] = [applyTo(m, tail.x, tail.y), applyTo(m, tip.x, tip.y)];
    const seen = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    expect(Math.abs(seen / 15 - Math.round(seen / 15))).toBeLessThan(0.01);
    // With no camera to turn it, the steps are as they always were.
    expect(arrowGripOps(arrow, "tip", { x: 1250, y: 230 }, frame, true, 0)).toEqual(arrowGripOps(arrow, "tip", { x: 1250, y: 230 }, frame, true));
  });
});

describe("adding with the pointer under a camera", () => {
  const frame = { width: W, height: H };
  // The scene with its shapes track empty, so a new shape goes there, under the camera.
  const open = (cam: Clip | null = camera({ x: 0.6, y: 0.45, scale: 1.5, rotation: 10 })) => {
    const doc = scene(cam);
    doc.tracks[3].clips = [];
    return doc;
  };
  const drawn = (doc: TimelineDoc, tool: "rect" | "arrow", from: Point, to: Point) => {
    const placement = placeShape(doc, tool, drawnGeometry(tool, from, to, { shift: false, centre: false }, frame), { start: 0, duration: 60, trackId: "box" }, () => "new");
    if (!placement.ok) throw new Error("no room");
    return placement.ops;
  };

  it("a shape drawn with a drag is drawn where the drag went: its box on the two points, at the size dragged", () => {
    const doc = open();
    const ops = placedUnderCamera(doc, drawn(doc, "rect", { x: 900, y: 300 }, { x: 1300, y: 600 }), 10, true);
    const after = run(doc, ops);
    expect(findClip(after, "new")?.track.id).toBe("box");
    const want = [{ x: 900, y: 300 }, { x: 1300, y: 300 }, { x: 1300, y: 600 }, { x: 900, y: 600 }];
    corners(itemOf(after, "new")).forEach((corner, i) => close(corner, want[i]));
    // Its own size is the drag's over the zoom, so its outline keeps its width.
    expect(findClip(after, "new")!.clip).toMatchObject({ width: 266.67, height: 200, transform: { rotation: 10, scale: 1 } });
  });

  it("a line drawn with a drag runs from the press to the pointer as it is seen", () => {
    const doc = open();
    const after = run(doc, placedUnderCamera(doc, drawn(doc, "arrow", { x: 400, y: 700 }, { x: 1100, y: 250 }), 10, true));
    const m = itemOf(after, "new").camera!;
    const { tail, tip } = arrowEnds(findClip(after, "new")!.clip as ShapeClip, frame);
    close(applyTo(m, tail.x, tail.y), { x: 400, y: 700 });
    close(applyTo(m, tip.x, tip.y), { x: 1100, y: 250 });
  });

  it("text added with a click has its middle drawn where the click was", () => {
    const doc = open();
    doc.tracks.splice(4, 0, track("words", "text", []) as never);
    const ops: OpInput[] = [{ op: "add_clip", trackId: "words", clip: { id: "title", type: "text", text: "hello", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM, x: 0.25, y: 0.75 }, style: { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center" } } }];
    const after = run(doc, placedUnderCamera(doc, ops, 10, false));
    close(itemOf(after, "title").center, { x: 0.25 * W, y: 0.75 * H });
    // Only its place: its size and turn are its own, and the camera's zoom and roll draw it as they draw the rest.
    expect(findClip(after, "title")!.clip.transform).toMatchObject({ scale: 1, rotation: 0 });
  });

  it("leaves the ops as they are where no camera will move what they add", () => {
    for (const doc of [open(null), open(camera()), open(camera({ x: 0.7 }, { start: 30, duration: 30 }))]) {
      const ops = drawn(doc, "rect", { x: 900, y: 300 }, { x: 1300, y: 600 });
      expect(placedUnderCamera(doc, ops, 10, true)).toBe(ops);
    }
    // A shape on a track in front of the camera is drawn where it is put already.
    const front = open();
    front.tracks.push(track("top", "shape", []) as never);
    const ops = placeShape(front, "rect", drawnGeometry("rect", { x: 900, y: 300 }, { x: 1300, y: 600 }, { shift: false, centre: false }, frame), { start: 0, duration: 60, trackId: "top" }, () => "new");
    if (!ops.ok) throw new Error("no room");
    expect(placedUnderCamera(front, ops.ops, 10, true)).toBe(ops.ops);
  });
});
