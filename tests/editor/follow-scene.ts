// The pretend video the Follow tests read, in place of a real file: small grey frames of a textured wall, the same on
// every run. Places are in the small frame's pixels.

export const FRAME = { width: 160, height: 90 };
type Place = { x: number; y: number };

// A place in the small frame as a share of it, which is how a clip's place on a frame-filling video is written.
export const share = (p: Place): Place => ({ x: p.x / (FRAME.width - 1), y: p.y / (FRAME.height - 1) });

const texture = (x: number, y: number) => 90 + 40 * Math.sin(x * 0.31) * Math.cos(y * 0.27) + 25 * Math.sin((x + y) * 0.11) + 15 * Math.sin(x * 0.9 + y * 1.3);

// One frame: the wall, seen by a camera `camera` pixels off, with a patterned square on it at `square` (none for null).
export function wall(square: Place | null, camera: Place = { x: 0, y: 0 }): Uint8ClampedArray {
  const { width, height } = FRAME;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let v = texture(x - camera.x, y - camera.y);
    if (square && Math.abs(x - Math.round(square.x)) <= 6 && Math.abs(y - Math.round(square.y)) <= 6) v = (x + y) % 2 === 0 ? 250 : 60;
    rgba.set([v, v, v, 255], (y * width + x) * 4);
  }
  return rgba;
}

// A frame of one flat grey: nothing in it to tell one place from another.
export const blank = (): Uint8ClampedArray => new Uint8ClampedArray(FRAME.width * FRAME.height * 4).fill(128);

// A frame of any size with a patterned plate on the wall, for following a thing that grows and turns. Places and
// sizes are given as in a frame 256 wide and 144 high, whatever the size it is drawn at (`side` pixels across): the
// plate's middle, how many times its own size it is, and how far it is turned, in degrees clockwise. half: how far
// the plate reaches from its middle at its own size. upTo: the plate is cut off this far along from its middle.
export function plateFrame(side: number, centre: Place, scale: number, degrees: number, half: Place = { x: 44, y: 14 }, upTo = half.x): { rgba: Uint8ClampedArray; width: number; height: number } {
  const [width, height] = [side, Math.round((side * 144) / 256)];
  const k = 256 / side;
  const turn = (degrees * Math.PI) / 180;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    // This pixel in the plate's own frame: moved to its middle, turned back, and brought to its own size.
    const [dx, dy] = [x * k - centre.x, y * k - centre.y];
    const lx = (dx * Math.cos(turn) + dy * Math.sin(turn)) / scale;
    const ly = (-dx * Math.sin(turn) + dy * Math.cos(turn)) / scale;
    const on = Math.abs(lx) <= half.x && lx <= upTo && Math.abs(ly) <= half.y;
    const v = on ? 128 + 50 * Math.sin(0.83 * lx + 0.21 * ly) + 40 * Math.sin(0.29 * lx - 0.77 * ly + 1) + 30 * Math.sin(0.47 * lx + 0.61 * ly + 2) : texture(x * k, y * k) * 0.6;
    rgba.set([v, v, v, 255], (y * width + x) * 4);
  }
  return { rgba, width, height };
}

// A flat grey frame, 256 by 144, with a patterned square (13 pixels a side) at each of the places given: the only
// things in it there are to hold on to. One byte a pixel, as the tracker takes its frames.
export function dotted(places: readonly Place[]): { data: Uint8Array; width: number; height: number } {
  const [width, height] = [256, 144];
  const data = new Uint8Array(width * height).fill(128);
  for (const at of places) for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) data[(Math.round(at.y) + dy) * width + Math.round(at.x) + dx] = (dx * 7 + dy * 13 + dx * dy) % 5 < 2 ? 240 : 40;
  return { data, width, height };
}
