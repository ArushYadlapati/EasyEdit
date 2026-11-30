// A clip turned in depth: the picture lies on a flat card that is leaned back (or forward) about its level middle
// line and turned about its upright one, and is seen from an eye in front of its middle. The compositor paints the
// clip flat, as it always has, and the graphics card draws that flat picture as the eye sees the card (finish-gl.ts),
// through the matrix made here. Everything here is in the canvas's own pixels.

// A 3 × 3 matrix by rows. A point (x, y) goes to ((m0·x + m1·y + m2) / w, (m3·x + m4·y + m5) / w), where
// w = m6·x + m7·y + m8; w at or below 0 is behind the eye.
export type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

const IDENTITY: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// The turns, in degrees. x leans the card back about its level middle line: positive takes its top away from the
// eye and brings its bottom nearer, so a title lies back like a floor. y turns it about its upright middle line:
// positive takes its right side away. The card is turned first and leaned after, so a lean is always about the
// frame's level line and a turn about the card's own upright one (as a camera that tilts down at a turned sign).
export type Turns = { x?: number; y?: number };

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

function times(m: Mat3, n: Mat3): Mat3 {
  const out: number[] = [];
  for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) out.push(m[row * 3] * n[col] + m[row * 3 + 1] * n[3 + col] + m[row * 3 + 2] * n[6 + col]);
  return out as unknown as Mat3;
}

const moved = (x: number, y: number): Mat3 => [1, 0, x, 0, 1, y, 0, 0, 1];

// How the canvas has the frame: the scale and turn of its transform, without its move. A point x frame pixels across
// and y down lands a·x + c·y across and b·x + d·y down on the canvas, as a canvas names those numbers.
export type Axes = { a: number; b: number; c: number; d: number };
const SAME: Axes = { a: 1, b: 0, c: 0, d: 1 };

// Where each point of the flat picture lands once it is tilted, both on the canvas. middle: the point it turns about,
// the clip's own middle on the canvas (where it is placed, the point it also turns and scales about). The card is
// turned in the frame's own axes and seen through the canvas's (axes), so a preview drawn at half size, a layer that
// stands smaller across than down, or a frame turned on its canvas each show the tilt the frame has. eye: how far the
// eye is in front of the card, in the frame's own pixels (with no axes, the canvas's). A card that is not turned at
// all gives back every point as it was.
export function tiltMatrix(middle: { x: number; y: number }, turns: Turns, eye: number, axes: Axes = SAME): Mat3 {
  const lean = toRadians(turns.x ?? 0);
  const turn = toRadians(turns.y ?? 0);
  if (lean === 0 && turn === 0) return IDENTITY;
  // A point of the card, (u, v) from its middle, once turned and then leaned: across, down and away from the eye.
  //   across = u·cos(turn)
  //   down   = u·sin(lean)·sin(turn) + v·cos(lean)
  //   away   = u·cos(lean)·sin(turn) − v·sin(lean)
  // It is seen where the line from the eye through it meets the picture's plane: (across, down) · eye / (eye + away).
  const [cl, sl, ct, st] = [Math.cos(lean), Math.sin(lean), Math.cos(turn), Math.sin(turn)];
  const seen: Mat3 = [ct, 0, 0, sl * st, cl, 0, (cl * st) / eye, -sl / eye, 1];
  const onCanvas: Mat3 = [axes.a, axes.c, 0, axes.b, axes.d, 0, 0, 0, 1];
  const onFrame = invert3(onCanvas);
  if (!onFrame) return IDENTITY;
  return times(moved(middle.x, middle.y), times(onCanvas, times(seen, times(onFrame, moved(-middle.x, -middle.y)))));
}

// The matrix that undoes one, or null for one that flattens the picture to a line.
export function invert3(m: Mat3): Mat3 | null {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return [A / det, (c * h - b * i) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, (c * d - a * f) / det, C / det, (b * g - a * h) / det, (a * e - b * d) / det];
}

// Where a point lands through a matrix, or null when it is behind the eye.
export function project(m: Mat3, x: number, y: number): { x: number; y: number } | null {
  const w = m[6] * x + m[7] * y + m[8];
  if (!(w > 0)) return null;
  return { x: (m[0] * x + m[1] * y + m[2]) / w, y: (m[3] * x + m[4] * y + m[5]) / w };
}

// What the graphics card is handed: for each pixel of the tilted picture, the place on the flat one it shows, as
// shares of the flat picture's width and height from its top left (canvas is its size, the canvas's own). A pixel
// whose line of sight meets the card only behind the eye comes out with its w at or below 0, and shows nothing.
export function tiltWarp(middle: { x: number; y: number }, turns: Turns, eye: number, canvas: { width: number; height: number }, axes: Axes = SAME): Mat3 {
  const back = invert3(tiltMatrix(middle, turns, eye, axes)) ?? IDENTITY;
  const [a, b, c, d, e, f, g, h, i] = back;
  // Undone by its own w, so the third row keeps its sign: in front of the eye is always w above 0.
  return [a / canvas.width, b / canvas.width, c / canvas.width, d / canvas.height, e / canvas.height, f / canvas.height, g, h, i];
}
