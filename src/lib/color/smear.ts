// A picture smeared along a line: a directional blur (every pixel along the same line) and a zoom blur (every pixel
// along its own line towards the picture's middle). The graphics card draws them (render/finish-gl.ts) by reading the
// picture at a row of places along the line and taking their average. Where the line lies and where those places are
// is worked out here in plain code, which imports nothing, so it can be tested where no graphics card is.

type Size = { width: number; height: number };
type Point = [number, number];

// The most places read along one line.
export const SMEAR_TAPS = 48;
// How far a zoom blur at full strength smears a pixel: this share of the way to the middle.
export const ZOOM_REACH = 0.5;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

// A directional blur's line as shares of the frame, sideways and down. length: project pixels. angle: degrees, 0
// sideways, 90 straight down. A line turned half way round is the same line.
export function smearVector(length: number, angle: number, project: Size): Point {
  if (length <= 0) return [0, 0];
  const turn = (angle * Math.PI) / 180;
  return [(Math.cos(turn) * length) / project.width, (Math.sin(turn) * length) / project.height];
}

// The line one pixel is smeared along, in shares of the frame: where it starts and how far it runs. at: the pixel.
// along: the directional blur's line, which lies half to each side of the pixel. zoom: the zoom blur's strength, 0 to
// 1, whose line runs from the pixel towards the middle and never past it, so it never leaves the frame. With both,
// the two are added into one line, which is what a camera that turns while it zooms would draw.
export function smearLine(at: Readonly<Point>, along: Readonly<Point>, zoom: number, middle: Readonly<Point>): { from: Point; along: Point } {
  const reach = zoom * ZOOM_REACH;
  return {
    from: [at[0] - along[0] / 2, at[1] - along[1] / 2],
    along: [along[0] + (middle[0] - at[0]) * reach, along[1] + (middle[1] - at[1]) * reach],
  };
}

// How far a zoom blur pushes a picture's edge outwards, as a share of how far that edge is from the middle: a pixel
// reads towards the middle by ZOOM_REACH of the way at full strength, so it takes in the edge from that much further
// out. zoom: 0 to 1.
export function zoomSpill(zoom: number): number {
  const reach = clamp(zoom, 0, 1) * ZOOM_REACH;
  return reach / (1 - reach);
}

// How many places are read along a line this many canvas pixels long: one a pixel, up to the most.
export function smearTaps(length: number): number {
  return clamp(Math.ceil(length), 1, SMEAR_TAPS);
}

// Where along the line place i of `taps` is read, as a share of the line. While the places are a pixel apart or
// closer each sits in the middle of its own stretch. Further apart they would show as bands, so every pixel shifts
// its places by an amount of its own (jitter, 0 to 1), which turns the bands into fine noise; the shift comes in
// between one pixel apart and two.
export function smearStep(i: number, taps: number, length: number, jitter: number): number {
  const shake = clamp(length / taps - 1, 0, 1);
  return (i + 0.5 + (jitter - 0.5) * shake) / taps;
}

// How much of the fine work (sharpening, a tape's sideways smear) is still done on a pixel smeared this many canvas
// pixels: all of it up to one pixel, none from three. Sharpening a smeared picture would lay its crisp edges back on.
export function smearFine(length: number): number {
  const t = clamp((length - 1) / 2, 0, 1);
  return 1 - t * t * (3 - 2 * t);
}
