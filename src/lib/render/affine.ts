import { stretchOf } from "@/lib/timeline/presets";
import type { Transform } from "@/lib/timeline/types";

// A canvas transform, as a canvas names its six numbers: a point (x, y) lands at (a·x + c·y + e, b·x + d·y + f).
export type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };

// first, then second: the one transform that does what the two do in that order when a canvas is given `second`
// before `first` (as translate, then rotate, then scale place a clip).
export function multiply(m: Matrix, n: Matrix): Matrix {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f,
  };
}

// The transform that undoes one. A transform that flattens everything to a line or a point cannot be undone: null.
export function invert(m: Matrix): Matrix | null {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det,
  };
}

export function applyTo(m: Matrix, x: number, y: number): { x: number; y: number } {
  return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f };
}

// Where a clip's own pixels land on the frame, in project pixels: moved to its place, turned, then scaled (and
// stretched), exactly as the compositor places it with translate, rotate and scale.
export function placement(t: Pick<Transform, "x" | "y" | "scale" | "rotation" | "stretch">, frame: { width: number; height: number }): Matrix {
  const turn = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const across = t.scale * stretchOf(t);
  return { a: cos * across, b: sin * across, c: -sin * t.scale, d: cos * t.scale, e: t.x * frame.width, f: t.y * frame.height };
}
