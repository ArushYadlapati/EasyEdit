import { describe, expect, it } from "vitest";
import { invert3, project, tiltMatrix, tiltWarp, type Mat3 } from "@/lib/render/tilt";

// A clip whose middle sits at (500, 400) on the canvas, seen from 1000 canvas pixels away.
const MIDDLE = { x: 500, y: 400 };
const EYE = 1000;
const at = (m: Mat3, x: number, y: number) => project(m, x, y)!;
const close = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};

describe("where a tilted clip's points land", () => {
  it("with no turn, every point stays where it is", () => {
    const m = tiltMatrix(MIDDLE, { x: 0, y: 0 }, EYE);
    expect([...m]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    for (const [x, y] of [[0, 0], [300, 200], [1000, 800]]) close(at(m, x, y), x, y);
  });

  it("leaning back tips the top away, so the top edge is shorter and the bottom one longer, and the middle line stays", () => {
    const m = tiltMatrix(MIDDLE, { x: 60 }, EYE);
    // A box 400 wide and 400 high about the middle. Its top lies 200 · sin 60 = 173.2 away and its bottom as near.
    const far = EYE + 200 * Math.sin(Math.PI / 3);
    const near = EYE - 200 * Math.sin(Math.PI / 3);
    const down = 200 * Math.cos(Math.PI / 3);
    close(at(m, 300, 200), 500 - (200 * EYE) / far, 400 - (down * EYE) / far);
    close(at(m, 700, 200), 500 + (200 * EYE) / far, 400 - (down * EYE) / far);
    close(at(m, 700, 600), 500 + (200 * EYE) / near, 400 + (down * EYE) / near);
    close(at(m, 300, 600), 500 - (200 * EYE) / near, 400 + (down * EYE) / near);
    // The line it turns about does not move, nor does the middle.
    close(at(m, 300, 400), 300, 400);
    close(at(m, 640, 400), 640, 400);
    // Seen from the front, the top is the shorter edge: a floor going away.
    const top = at(m, 700, 200).x - at(m, 300, 200).x;
    const bottom = at(m, 700, 600).x - at(m, 300, 600).x;
    expect(top).toBeLessThan(400);
    expect(bottom).toBeGreaterThan(400);
  });

  it("a negative lean tips the bottom away instead", () => {
    const m = tiltMatrix(MIDDLE, { x: -60 }, EYE);
    expect(at(m, 700, 600).x - at(m, 300, 600).x).toBeLessThan(at(m, 700, 200).x - at(m, 300, 200).x);
  });

  it("a turn swings the right side away, about the upright middle line", () => {
    const m = tiltMatrix(MIDDLE, { y: 45 }, EYE);
    const far = EYE + 200 * Math.sin(Math.PI / 4);
    const across = 200 * Math.cos(Math.PI / 4);
    close(at(m, 700, 200), 500 + (across * EYE) / far, 400 - (200 * EYE) / far);
    close(at(m, 700, 600), 500 + (across * EYE) / far, 400 + (200 * EYE) / far);
    // The right edge is the shorter, the left the longer.
    const right = at(m, 700, 600).y - at(m, 700, 200).y;
    const left = at(m, 300, 600).y - at(m, 300, 200).y;
    expect(right).toBeLessThan(400);
    expect(left).toBeGreaterThan(400);
    close(at(m, 500, 100), 500, 100);
  });

  it("both at once: turned about its own upright line first, then leaned back about the frame's level one", () => {
    const [lean, turn] = [Math.PI / 6, Math.PI / 4];
    const m = tiltMatrix(MIDDLE, { x: 30, y: 45 }, EYE);
    // The corner (u, v) = (200, −200) from the middle, turned and then leaned, then seen.
    const [u, v] = [200, -200];
    const x = u * Math.cos(turn);
    const y = u * Math.sin(lean) * Math.sin(turn) + v * Math.cos(lean);
    const z = u * Math.cos(lean) * Math.sin(turn) - v * Math.sin(lean);
    close(at(m, 700, 200), 500 + (x * EYE) / (EYE + z), 400 + (y * EYE) / (EYE + z));
  });

  it("is sharper the nearer the eye: the same lean from further away is nearly flat", () => {
    const near = tiltMatrix(MIDDLE, { x: 60 }, 300);
    const far = tiltMatrix(MIDDLE, { x: 60 }, 1e7);
    const width = (m: Mat3, y: number) => at(m, 700, y).x - at(m, 300, y).x;
    expect(width(near, 200) / width(near, 600)).toBeLessThan(width(far, 200) / width(far, 600));
    // From very far a lean only squashes it: the top edge as long as the bottom.
    expect(width(far, 200)).toBeCloseTo(400, 1);
    expect(at(far, 500, 200).y).toBeCloseTo(400 - 200 * Math.cos(Math.PI / 3), 1);
  });

  it("is turned in the frame's own axes, however the canvas has the frame: scaled the same both ways it is only seen nearer", () => {
    // A frame drawn at half size: the eye 1000 frame pixels away is 500 canvas pixels away.
    const half = tiltMatrix(MIDDLE, { x: 35, y: 50 }, EYE, { a: 0.5, b: 0, c: 0, d: 0.5 });
    const seen = tiltMatrix(MIDDLE, { x: 35, y: 50 }, EYE / 2);
    for (const [x, y] of [[300, 200], [700, 600], [450, 380]]) close(at(half, x, y), at(seen, x, y).x, at(seen, x, y).y);
  });

  it("drawn smaller across than down, it is the tilt of the frame made smaller the same way", () => {
    // The frame is shrunk to 0.8 across and 0.9 down about the clip's middle, as a blur's layer shrinks it.
    const axes = { a: 0.8, b: 0, c: 0, d: 0.9 };
    const onFrame = tiltMatrix({ x: 0, y: 0 }, { x: 30, y: -45 }, EYE);
    const shrunk = tiltMatrix(MIDDLE, { x: 30, y: -45 }, EYE, axes);
    for (const [u, v] of [[-200, -150], [200, -150], [200, 150], [-200, 150], [80, -40]]) {
      // A point of the clip, (u, v) frame pixels from its middle, as the shrunk canvas has it, then tilted there.
      const there = at(shrunk, MIDDLE.x + 0.8 * u, MIDDLE.y + 0.9 * v);
      // The same point tilted on the frame, then shrunk.
      const tilted = at(onFrame, u, v);
      close(there, MIDDLE.x + 0.8 * tilted.x, MIDDLE.y + 0.9 * tilted.y);
    }
  });

  it("a canvas turned with the frame turns the tilt with it", () => {
    // The frame rolled a quarter turn on the canvas, its top on the canvas's right: a lean back takes the canvas's
    // right side away, which is a turn there.
    const rolled = tiltMatrix(MIDDLE, { x: 40 }, EYE, { a: 0, b: 1, c: -1, d: 0 });
    const turned = tiltMatrix(MIDDLE, { y: 40 }, EYE);
    for (const [x, y] of [[300, 200], [700, 600], [520, 330]]) close(at(rolled, x, y), at(turned, x, y).x, at(turned, x, y).y);
  });

  it("a point that comes round behind the eye lands nowhere", () => {
    const m = tiltMatrix(MIDDLE, { x: 80 }, 300);
    // 400 below the middle, leaned 80 degrees towards the eye, it is 394 nearer than the middle: behind an eye 300 away.
    expect(project(m, 500, 800)).toBeNull();
    expect(project(m, 500, 600)).not.toBeNull();
  });
});

describe("what the shader is handed", () => {
  it("undoes the tilt: each point a tilt moves is brought back to where it was", () => {
    const m = tiltMatrix(MIDDLE, { x: 35, y: -50 }, 800);
    const back = invert3(m)!;
    for (const [x, y] of [[300, 200], [700, 200], [700, 600], [300, 600], [500, 400], [120, 900]]) {
      const seen = at(m, x, y);
      close(at(back, seen.x, seen.y), x, y);
    }
  });

  it("is that undoing, from a canvas pixel to a share of the flat picture across and down", () => {
    const canvas = { width: 1000, height: 800 };
    const warp = tiltWarp(MIDDLE, { x: 35, y: -50 }, 800, canvas);
    const m = tiltMatrix(MIDDLE, { x: 35, y: -50 }, 800);
    for (const [x, y] of [[300, 200], [700, 600], [500, 400]]) {
      const seen = at(m, x, y);
      close(at(warp, seen.x, seen.y), x / canvas.width, y / canvas.height);
    }
    // Flat, it is only the canvas's own size.
    expect([...tiltWarp(MIDDLE, { x: 0, y: 0 }, 800, canvas)]).toEqual([1 / 1000, 0, 0, 0, 1 / 800, 0, 0, 0, 1]);
  });

  it("says which canvas pixels look behind the eye: the third number comes out at or below 0 there", () => {
    const canvas = { width: 1000, height: 800 };
    const warp = tiltWarp(MIDDLE, { x: 80 }, 300, canvas);
    const w = (x: number, y: number) => warp[6] * x + warp[7] * y + warp[8];
    // The middle is in front of the eye; far above the horizon, a pixel's line of sight meets the flat picture's
    // plane only behind the eye.
    expect(w(500, 400)).toBeGreaterThan(0);
    expect(w(500, -2000)).toBeLessThanOrEqual(0);
  });
});
