import { describe, expect, it } from "vitest";
import { applyTo, multiply, placement } from "@/lib/render/affine";
import {
  AT_REST,
  CAMERA_SHAKE_REACH,
  CAMERA_SHAKE_ROLL,
  DEFAULT_TRANSFORM,
  cameraMatrix,
  cameraOver,
  cameraPeakZoom,
  cameraShake,
  cameraView,
  camerasAt,
  throughCamera,
  type CameraClip,
  type CameraView,
  type Clip,
  type Track,
  type Transform,
} from "@/lib/timeline";
import { video } from "../editor/fixtures";

// The camera's move as plain numbers: how a clip at a depth is placed under it, which camera moves which track, and
// its shake.

const WIDE = { width: 1920, height: 1080, fps: 30 };
const SQUARE = { width: 1000, height: 1000, fps: 30 };
const at = (x: number, y: number, extra: Partial<Transform> = {}): Transform => ({ ...DEFAULT_TRANSFORM, x, y, ...extra });
const view = (extra: Partial<CameraView>): CameraView => ({ ...AT_REST, ...extra });
const camera = (id: string, start: number, duration: number, extra: Partial<CameraClip> = {}): CameraClip => ({ id, type: "camera", start, duration, transform: { ...DEFAULT_TRANSFORM }, ...extra });
const track = (id: string, clips: Clip[], extra: Partial<Track> = {}): Track => ({ id, kind: "video", name: id, muted: false, hidden: false, locked: false, clips, ...extra });

describe("a clip under a camera", () => {
  it("is left exactly as it is by a camera at rest, and by any camera at depth 0", () => {
    const t = at(0.1, 0.3, { scale: 0.7, rotation: 12 });
    expect(throughCamera(t, AT_REST, 1, WIDE)).toBe(t);
    expect(throughCamera(t, view({ x: 0.7, y: 0.2, zoom: 3, roll: 20 }), 0, WIDE)).toBe(t);
  });

  it("has the point the camera looks at drawn at the frame's middle, at depth 1", () => {
    for (const v of [view({ x: 0.6, y: 0.4 }), view({ x: 0.6, y: 0.4, zoom: 2.5, roll: 30 })]) {
      const moved = throughCamera(at(0.6, 0.4), v, 1, WIDE);
      expect(moved.x).toBeCloseTo(0.5, 12);
      expect(moved.y).toBeCloseTo(0.5, 12);
    }
  });

  it("looking right of the middle slides the picture left, by the pan times the clip's depth", () => {
    const right = view({ x: 0.6 });
    expect(throughCamera(at(0.5, 0.5), right, 1, WIDE).x).toBeCloseTo(0.4, 12);
    expect(throughCamera(at(0.5, 0.5), right, 0.5, WIDE).x).toBeCloseTo(0.45, 12);
    expect(throughCamera(at(0.5, 0.5), right, 2, WIDE).x).toBeCloseTo(0.3, 12);
    expect(throughCamera(at(0.3, 0.8), view({ y: 0.4 }), 1, WIDE)).toMatchObject({ x: 0.3, y: expect.closeTo(0.9, 12), scale: 1, rotation: 0 });
  });

  it("zooms by the camera's zoom to the power of its depth, about the middle", () => {
    const closer = view({ zoom: 2 });
    const t = at(0.75, 0.5, { scale: 0.5 });
    expect(throughCamera(t, closer, 1, WIDE)).toMatchObject({ x: expect.closeTo(1, 12), y: 0.5, scale: 1 });
    expect(throughCamera(t, closer, 2, WIDE)).toMatchObject({ x: expect.closeTo(1.5, 12), scale: 2 });
    expect(throughCamera(t, closer, 0.5, WIDE)).toMatchObject({ x: expect.closeTo(0.5 + 0.25 * Math.SQRT2, 12), scale: expect.closeTo(0.5 * Math.SQRT2, 12) });
    // Pulled back, things come nearer the middle and smaller.
    expect(throughCamera(t, view({ zoom: 0.5 }), 1, WIDE)).toMatchObject({ x: expect.closeTo(0.625, 12), scale: 0.25 });
  });

  it("rolls fully at any depth above 0, the picture turning the other way to the camera", () => {
    // A point right of the middle of a square frame goes up when the camera rolls a quarter turn clockwise.
    for (const depth of [0.3, 1, 2]) {
      const moved = throughCamera(at(0.75, 0.5, { rotation: 10 }), view({ roll: 90 }), depth, SQUARE);
      expect(moved.rotation, `depth ${depth}`).toBeCloseTo(-80, 12);
      if (depth === 1) expect(moved).toMatchObject({ x: expect.closeTo(0.5, 12), y: expect.closeTo(0.25, 12) });
    }
    // In a wide frame it turns by the frame's pixels, not its shares: 480 pixels right is 480 pixels up.
    expect(throughCamera(at(0.75, 0.5), view({ roll: 90 }), 1, WIDE).y).toBeCloseTo(0.5 - 480 / 1080, 12);
  });

  it("is placed exactly as the camera's own move laid over the clip's placement would place it, stretch and all", () => {
    const views = [view({ x: 0.62, y: 0.43, zoom: 1.7, roll: -14 }), view({ x: 0.3, zoom: 0.6, roll: 33 }), view({ y: 0.9, zoom: 3 })];
    const clips = [at(0.2, 0.7, { scale: 0.4, rotation: 25, stretch: 1.8 }), at(1.2, -0.3, { scale: 2, rotation: -170 }), at(0.5, 0.5)];
    for (const v of views) {
      for (const t of clips) {
        for (const depth of [0.25, 1, 1.6, 2]) {
          const laid = multiply(cameraMatrix(v, depth, WIDE), placement(t, WIDE));
          const folded = placement(throughCamera(t, v, depth, WIDE), WIDE);
          for (const [x, y] of [[0, 0], [300, -120], [-640, 410]]) {
            const a = applyTo(laid, x, y);
            const b = applyTo(folded, x, y);
            expect(a.x).toBeCloseTo(b.x, 6);
            expect(a.y).toBeCloseTo(b.y, 6);
          }
        }
      }
    }
  });

  it("the camera's own move is nothing at rest or at depth 0, and puts the point it looks at on the middle", () => {
    expect(cameraMatrix(AT_REST, 1, WIDE)).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    expect(cameraMatrix(view({ x: 0.7, zoom: 2 }), 0, WIDE)).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    const middle = applyTo(cameraMatrix(view({ x: 0.7, y: 0.2, zoom: 2, roll: 40 }), 1, WIDE), 0.7 * 1920, 0.2 * 1080);
    expect(middle.x).toBeCloseTo(960, 9);
    expect(middle.y).toBeCloseTo(540, 9);
  });
});

describe("where a camera looks", () => {
  it("is its place, its zoom and its roll, and with no shake nothing more", () => {
    const cam = camera("k1", 0, 60, { transform: { ...DEFAULT_TRANSFORM, x: 0.6, y: 0.45, scale: 1.3, rotation: 4 } });
    expect(cameraView(cam, cam.transform, 12, WIDE)).toEqual({ x: 0.6, y: 0.45, zoom: 1.3, roll: 4 });
    expect(cameraView({ ...cam, shake: null }, cam.transform, 12, WIDE)).toEqual({ x: 0.6, y: 0.45, zoom: 1.3, roll: 4 });
    expect(cameraView({ ...cam, shake: { amount: 0 } }, cam.transform, 12, WIDE)).toEqual({ x: 0.6, y: 0.45, zoom: 1.3, roll: 4 });
  });

  it("with a shake, wanders about its place by a share of the frame's shorter side and a little roll", () => {
    const cam = camera("k1", 0, 600, { shake: { amount: 1 } });
    const seen = Array.from({ length: 1800 }, (_, i) => cameraView(cam, cam.transform, i / 3, WIDE));
    const across = seen.map((v) => ((v.x - 0.5) * WIDE.width) / WIDE.height);
    const down = seen.map((v) => v.y - 0.5);
    const rolls = seen.map((v) => v.roll);
    for (const [list, most] of [[across, CAMERA_SHAKE_REACH], [down, CAMERA_SHAKE_REACH], [rolls, CAMERA_SHAKE_ROLL]] as const) {
      const far = Math.max(...list.map(Math.abs));
      expect(far).toBeLessThanOrEqual(most + 1e-12);
      expect(far).toBeGreaterThan(most * 0.6);
    }
    expect(CAMERA_SHAKE_REACH).toBe(0.02);
    expect(CAMERA_SHAKE_ROLL).toBe(1.5);
    expect(seen.every((v) => v.zoom === 1)).toBe(true);
    // Half the amount, half as far.
    const half = cameraView({ ...cam, shake: { amount: 0.5 } }, cam.transform, 77, WIDE);
    expect(half.x - 0.5).toBeCloseTo((seen[231].x - 0.5) / 2, 12);
    expect(half.roll).toBeCloseTo(seen[231].roll / 2, 12);
  });
});

describe("a zoom that dips to nothing", () => {
  it("is held to a sliver, so a curve that overshoots past 0 still places every clip somewhere", () => {
    // A hand-shaped curve on the zoom can carry it to 0 or below between two keyframes.
    const dipping = camera("k1", 0, 60, { keyframes: { scale: [{ at: 0, value: 1, curve: [0.3, -2, 0.6, -2] }, { at: 60, value: 1.5 }] } });
    for (const frame of [10, 20, 30]) {
      const seen = cameraView(dipping, { ...DEFAULT_TRANSFORM, scale: frame === 10 ? 0 : -0.8 }, frame, WIDE);
      expect(seen.zoom).toBeGreaterThan(0);
      for (const depth of [0.5, 1, 2]) {
        const t = throughCamera(at(0.3, 0.6), seen, depth, WIDE);
        expect([t.x, t.y, t.scale, t.rotation].every(Number.isFinite), `frame ${frame} depth ${depth}`).toBe(true);
      }
    }
  });
});

describe("a shake", () => {
  it("is none with no shake or no amount", () => {
    expect(cameraShake(null, 3, 30)).toEqual({ dx: 0, dy: 0, roll: 0 });
    expect(cameraShake(undefined, 3, 30)).toEqual({ dx: 0, dy: 0, roll: 0 });
    expect(cameraShake({ amount: 0, speed: 2 }, 3, 30)).toEqual({ dx: 0, dy: 0, roll: 0 });
  });

  it("is a function of the time alone: the same at the same second at any frame rate, and moving from one moment to the next", () => {
    for (const speed of [0.25, 1, 2]) {
      for (const seconds of [0, 0.5, 1.37, 12.9]) {
        expect(cameraShake({ amount: 0.7, speed }, seconds, 24)).toEqual(cameraShake({ amount: 0.7, speed }, seconds, 60));
      }
    }
    const a = cameraShake({ amount: 1 }, 1, 30);
    const b = cameraShake({ amount: 1 }, 1 + 1 / 30, 30);
    expect(a).not.toEqual(b);
    expect(cameraShake({ amount: 1 }, 1, 30)).toEqual(a);
  });

  it("at twice the speed is a second's shake in half a second", () => {
    expect(cameraShake({ amount: 1, speed: 2 }, 0.8, 30)).toEqual(cameraShake({ amount: 1, speed: 1 }, 1.6, 30));
  });

  it("never wobbles faster than a frame can show, so a quick one at a low frame rate is held to it", () => {
    // Its fastest wobble at twice the speed is still under what 24 frames a second can show, so it is the same there
    // as at 60; at four times the speed it would turn more than that between two of those frames, and is held back.
    expect(cameraShake({ amount: 1, speed: 2 }, 0.3, 24)).toEqual(cameraShake({ amount: 1, speed: 2 }, 0.3, 60));
    expect(cameraShake({ amount: 1, speed: 4 }, 0.3, 24)).not.toEqual(cameraShake({ amount: 1, speed: 4 }, 0.3, 60));
    expect(cameraShake({ amount: 1, speed: 4 }, 0.3, 60)).not.toEqual(cameraShake({ amount: 1, speed: 2 }, 0.3, 60));
  });
});

describe("which camera moves a clip", () => {
  // Back to front: v1, o1, o2, o3.
  const tracks = (): Track[] => [
    track("v1", [video("c1", 0, 300)]),
    track("o1", [camera("near", 0, 100)]),
    track("o2", [video("c2", 0, 300)]),
    track("o3", [camera("far", 50, 100), camera("late", 200, 50)]),
  ];

  it("is the camera on the nearest track in front of the clip's own that is on at that frame", () => {
    const on = (frame: number) => camerasAt(tracks(), frame);
    expect(cameraOver(on(10), 0)?.id).toBe("near");
    expect(cameraOver(on(10), 2)).toBeNull();
    expect(cameraOver(on(60), 0)?.id).toBe("near");
    expect(cameraOver(on(60), 2)?.id).toBe("far");
    // Once the nearer one ends, the one further in front takes over.
    expect(cameraOver(on(120), 0)?.id).toBe("far");
    expect(cameraOver(on(160), 0)).toBeNull();
    expect(cameraOver(on(210), 2)?.id).toBe("late");
    // A camera never moves its own track or anything in front of it.
    expect(cameraOver(on(60), 3)).toBeNull();
  });

  it("is never one on a hidden track", () => {
    const hidden = tracks().map((t) => (t.id === "o1" ? { ...t, hidden: true } : t));
    expect(cameraOver(camerasAt(hidden, 10), 0)).toBeNull();
    expect(cameraOver(camerasAt(hidden, 60), 0)?.id).toBe("far");
  });

  it("a project with no camera has none at any frame", () => {
    const none = [track("v1", [video("c1", 0, 300)])];
    expect(camerasAt(none, 0)).toEqual([]);
    expect(camerasAt(none, 0)).toBe(camerasAt(none, 100));
  });
});

describe("how much larger a camera draws a picture", () => {
  it("is the most its zoom reaches while they overlap, to the power of the picture's depth, and never less than 1", () => {
    const zooming = camera("k1", 50, 100, { keyframes: { scale: [{ at: 0, value: 1 }, { at: 100, value: 2.5 }] } });
    const list = [track("v1", [video("c1", 0, 300, { depth: 2 }), video("c2", 400, 30)]), track("o1", [zooming, camera("k2", 400, 30, { transform: { ...DEFAULT_TRANSFORM, scale: 0.5 } })])];
    const [c1, c2] = list[0].clips;
    expect(cameraPeakZoom(list, 0, c1)).toBeCloseTo(6.25, 12);
    expect(cameraPeakZoom(list, 0, { ...c1, depth: 1 } as Clip)).toBeCloseTo(2.5, 12);
    expect(cameraPeakZoom(list, 0, { ...c1, depth: 0 } as Clip)).toBe(1);
    // A camera that only pulls back asks for nothing smaller.
    expect(cameraPeakZoom(list, 0, c2)).toBe(1);
    // Nor does one that never overlaps the picture, is behind it, or is hidden.
    expect(cameraPeakZoom(list, 0, video("c3", 160, 30))).toBe(1);
    expect(cameraPeakZoom([list[1], list[0]], 1, c1)).toBe(1);
    expect(cameraPeakZoom([list[0], { ...list[1], hidden: true }], 0, c1)).toBe(1);
  });
});
