import { describe, expect, it } from "vitest";
import { SMEAR_TAPS, ZOOM_REACH, smearFine, smearLine, smearStep, smearTaps, smearVector, zoomSpill } from "@/lib/color/smear";

const near = (a: number, b: number, by = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(by);
const FRAME = { width: 1000, height: 500 };

describe("a directional blur's line", () => {
  it("is as long as the blur, in shares of the frame: sideways at 0 degrees, straight down at 90", () => {
    const [x, y] = smearVector(100, 0, FRAME);
    near(x, 0.1);
    near(y, 0);
    const [dx, dy] = smearVector(100, 90, FRAME);
    near(dx, 0);
    near(dy, 0.2);
    const [sx, sy] = smearVector(100, 45, FRAME);
    near(sx * FRAME.width, 100 * Math.SQRT1_2);
    near(sy * FRAME.height, 100 * Math.SQRT1_2);
  });
  it("is the same line turned half way round, and no line at no length", () => {
    const a = smearVector(60, 30, FRAME);
    const b = smearVector(60, -150, FRAME);
    near(a[0], -b[0]);
    near(a[1], -b[1]);
    expect(smearVector(0, 77, FRAME)).toEqual([0, 0]);
  });
  it("lies half to each side of the pixel it blurs", () => {
    const line = smearLine([0.3, 0.6], [0.1, 0.04], 0, [0.5, 0.5]);
    near(line.from[0], 0.25);
    near(line.from[1], 0.58);
    expect(line.along).toEqual([0.1, 0.04]);
    // Its middle is the pixel itself.
    near(line.from[0] + line.along[0] / 2, 0.3);
    near(line.from[1] + line.along[1] / 2, 0.6);
  });
});

describe("a zoom blur's line", () => {
  it("runs from the pixel towards the picture's middle: half the way there at full strength", () => {
    expect(ZOOM_REACH).toBe(0.5);
    const line = smearLine([0.9, 0.1], [0, 0], 1, [0.5, 0.5]);
    expect(line.from).toEqual([0.9, 0.1]);
    near(line.along[0], -0.2);
    near(line.along[1], 0.2);
    const less = smearLine([0.9, 0.1], [0, 0], 0.25, [0.5, 0.5]);
    near(less.along[0], -0.05);
    near(less.along[1], 0.05);
  });
  it("pushes the picture's edge out by its share of the way from the middle: as far again at full strength, not at all at none", () => {
    expect(zoomSpill(0)).toBe(0);
    near(zoomSpill(1), 1);
    expect(zoomSpill(2)).toBe(zoomSpill(1));
    // The furthest pixel that still reads the picture: its line ends on the picture's edge.
    for (const zoom of [0.2, 0.5, 1]) {
      const edge = 0.2; // the picture's edge, this far right of its middle
      const line = smearLine([0.5 + edge * (1 + zoomSpill(zoom)), 0.5], [0, 0], zoom, [0.5, 0.5]);
      near(line.from[0] + line.along[0], 0.5 + edge);
    }
  });
  it("is no line at all at the middle itself, wherever the middle is", () => {
    expect(smearLine([0.5, 0.5], [0, 0], 1, [0.5, 0.5]).along).toEqual([0, 0]);
    expect(smearLine([0.2, 0.7], [0, 0], 1, [0.2, 0.7]).along).toEqual([0, 0]);
    near(smearLine([0.4, 0.7], [0, 0], 1, [0.2, 0.7]).along[0], -0.1);
  });
  it("never leaves the frame: its far end is always between the pixel and the middle", () => {
    for (const at of [[0, 0], [1, 0], [1, 1], [0.03, 0.97]] as const) {
      const line = smearLine([at[0], at[1]], [0, 0], 1, [0.5, 0.5]);
      const end = [line.from[0] + line.along[0], line.from[1] + line.along[1]];
      for (const v of end) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
  it("with a directional blur too is one line: the two moves added, as a camera that turns while it zooms would draw", () => {
    const line = smearLine([0.9, 0.1], [0.1, 0], 1, [0.5, 0.5]);
    near(line.from[0], 0.85);
    near(line.from[1], 0.1);
    near(line.along[0], 0.1 - 0.2);
    near(line.along[1], 0.2);
  });
});

describe("the taps along a smear", () => {
  it("are one to a canvas pixel of its length, at least one and no more than the most", () => {
    expect(smearTaps(0)).toBe(1);
    expect(smearTaps(0.4)).toBe(1);
    expect(smearTaps(1)).toBe(1);
    expect(smearTaps(1.2)).toBe(2);
    expect(smearTaps(17)).toBe(17);
    expect(smearTaps(SMEAR_TAPS)).toBe(SMEAR_TAPS);
    expect(smearTaps(4000)).toBe(SMEAR_TAPS);
  });
  it("sit in the middle of their own stretch while they are a pixel apart or closer, whatever the pixel's own shake", () => {
    for (const jitter of [0, 0.31, 0.99]) {
      expect(smearStep(0, 1, 0.5, jitter)).toBe(0.5);
      near(smearStep(3, 10, 10, jitter), 0.35);
      near(smearStep(SMEAR_TAPS - 1, SMEAR_TAPS, SMEAR_TAPS, jitter), (SMEAR_TAPS - 0.5) / SMEAR_TAPS);
    }
  });
  it("are shaken, each pixel by its own amount, once they are two pixels apart, so the gaps show as fine noise and not as bands", () => {
    const length = SMEAR_TAPS * 2;
    near(smearStep(0, SMEAR_TAPS, length, 0), 0);
    near(smearStep(0, SMEAR_TAPS, length, 0.75), 0.75 / SMEAR_TAPS);
    near(smearStep(5, SMEAR_TAPS, length * 3, 0.2), 5.2 / SMEAR_TAPS);
    // Between one and two pixels apart, the shake comes in bit by bit.
    near(smearStep(0, SMEAR_TAPS, SMEAR_TAPS * 1.5, 0), 0.25 / SMEAR_TAPS);
  });
  it("always fall inside the line, and cover it evenly", () => {
    for (const length of [0.2, 3, 30, 300]) {
      const taps = smearTaps(length);
      for (const jitter of [0, 0.5, 0.999]) {
        let sum = 0;
        for (let i = 0; i < taps; i++) {
          const at = smearStep(i, taps, length, jitter);
          expect(at).toBeGreaterThanOrEqual(0);
          expect(at).toBeLessThan(1);
          sum += at;
        }
        // The taps' middle is within half a tap of the line's middle.
        expect(Math.abs(sum / taps - 0.5)).toBeLessThanOrEqual(0.5 / taps + 1e-12);
      }
    }
  });
});

describe("fine work under a smear", () => {
  it("is done in full on a picture smeared a pixel or less, and not at all past three", () => {
    expect(smearFine(0)).toBe(1);
    expect(smearFine(1)).toBe(1);
    near(smearFine(2), 0.5);
    expect(smearFine(3)).toBe(0);
    expect(smearFine(400)).toBe(0);
  });
});
