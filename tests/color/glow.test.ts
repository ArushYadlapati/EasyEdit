import { describe, expect, it } from "vitest";
import { GLOW_GAIN, GLOW_KNEE, GLOW_SIGMA, GLOW_TAPS, gaussWeights, glowLight, glowOver, glowPlan, glowRadius, glowSpill, glowWeight } from "@/lib/color/glow";

const near = (a: number, b: number, by = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(by);
const nearAll = (a: readonly number[], b: readonly number[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((v, i) => near(v, b[i]));
};
const HD = { width: 1920, height: 1080 };
const TALL = { width: 1080, height: 1920 };

describe("how far a glow reaches", () => {
  it("is a share of the frame's shorter side: about 1.5% at no spread, 8% at full", () => {
    near(glowRadius(0, HD), 16.2);
    near(glowRadius(1, HD), 86.4);
    near(glowRadius(0.5, HD), (16.2 + 86.4) / 2);
    // A tall frame and a wide one of the same sides glow as far.
    expect(glowRadius(0.3, TALL)).toBe(glowRadius(0.3, HD));
  });
  it("stays between the two whatever it is handed", () => {
    expect(glowRadius(-1, HD)).toBe(glowRadius(0, HD));
    expect(glowRadius(7, HD)).toBe(glowRadius(1, HD));
  });
  it("lays its light no further past what gives it than the blur reads: one and a half times the reach", () => {
    near(glowSpill(0, HD), 1.5 * 16.2);
    near(glowSpill(1, HD), 1.5 * 86.4);
    // The blur reads GLOW_TAPS of the small picture's pixels to each side, and one more between two of them.
    for (const spread of [0, 0.4, 1]) {
      const plan = glowPlan(spread, HD, 1, HD);
      expect(Math.abs(glowSpill(spread, HD) - (GLOW_TAPS + 1) * (HD.width / plan.small.width))).toBeLessThan(1);
    }
  });
});

describe("how bright a part must be to glow", () => {
  it("at no threshold everything glows, as bright as it is", () => {
    for (const light of [0, 0.01, 0.3, 1]) expect(glowWeight(light, 0)).toBe(1);
    expect(glowLight([0.2, 0.4, 0.1], 0)).toEqual([0.2, 0.4, 0.1]);
  });
  it("a part well under the threshold gives no light, one well over gives all of its own", () => {
    expect(glowWeight(0.7 * (1 - GLOW_KNEE), 0.7)).toBe(0);
    expect(glowWeight(0.2, 0.7)).toBe(0);
    expect(glowWeight(0.7 * (1 + GLOW_KNEE), 0.7)).toBe(1);
    expect(glowWeight(1, 0.7)).toBe(1);
    near(glowWeight(0.7, 0.7), 0.5);
  });
  it("comes in smoothly, never falling as the part gets brighter or the threshold lower", () => {
    for (const threshold of [0.1, 0.4, 0.7, 1]) {
      let last = 0;
      for (let light = 0; light <= 1.0001; light += 0.01) {
        const w = glowWeight(light, threshold);
        expect(w).toBeGreaterThanOrEqual(last);
        expect(w).toBeLessThanOrEqual(1);
        // No jump: a hundredth more light is never a tenth more glow at once. (The lowest thresholds are left out:
        // their whole rise is a few hundredths wide.)
        if (threshold >= 0.4) expect(w - last).toBeLessThan(0.1);
        last = w;
      }
    }
    for (let threshold = 0.05; threshold <= 1; threshold += 0.05) expect(glowWeight(0.6, threshold)).toBeLessThanOrEqual(glowWeight(0.6, threshold - 0.05));
  });
  it("goes by a colour's brightest part, so a strong red or blue glows as white does, in its own colour", () => {
    expect(glowLight([1, 0, 0], 0.7)).toEqual([1, 0, 0]);
    expect(glowLight([0, 0.1, 1], 0.7)).toEqual([0, 0.1, 1]);
    expect(glowLight([0.3, 0.3, 0.3], 0.7)).toEqual([0, 0, 0]);
    const [r, g, b] = glowLight([0.7, 0.35, 0], 0.7);
    near(r, 0.35);
    near(g, 0.175);
    expect(b).toBe(0);
  });
  it("at the very top only the brightest still glows, and at half", () => {
    near(glowWeight(1, 1), 0.5);
    expect(glowWeight(0.75, 1)).toBe(0);
  });
});

describe("the blur's weights", () => {
  it("are the middle and each step out from it, and add up to 1 with both sides counted", () => {
    for (const sigma of [0.4, 1, 2, GLOW_SIGMA, 3.3]) {
      const w = gaussWeights(sigma);
      expect(w).toHaveLength(GLOW_TAPS + 1);
      near(w[0] + 2 * w.slice(1).reduce((a, b) => a + b, 0), 1, 1e-12);
      for (let i = 1; i < w.length; i++) expect(w[i]).toBeLessThan(w[i - 1]);
    }
  });
  it("fall off as a bell: one step of its width out is e to the minus a half of the middle", () => {
    const w = gaussWeights(2);
    near(w[2] / w[0], Math.exp(-0.5), 1e-12);
    near(w[4] / w[0], Math.exp(-2), 1e-12);
  });
  it("with no width to speak of, are the middle alone", () => {
    expect(gaussWeights(0)).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(gaussWeights(0.001)[0]).toBe(1);
  });
  it("reach far enough that what is cut off is next to nothing", () => {
    const sigma = GLOW_SIGMA;
    let all = 0;
    for (let i = -200; i <= 200; i++) all += Math.exp(-(i * i) / (2 * sigma * sigma));
    let kept = 0;
    for (let i = -GLOW_TAPS; i <= GLOW_TAPS; i++) kept += Math.exp(-(i * i) / (2 * sigma * sigma));
    expect(kept / all).toBeGreaterThan(0.99);
  });
});

describe("the sizes a glow is worked at", () => {
  it("an export and a half-size preview gather and blur at the same sizes, so they glow alike", () => {
    for (const spread of [0, 0.3, 1]) {
      const full = glowPlan(spread, TALL, 1, TALL);
      const half = glowPlan(spread, TALL, 0.5, { width: 540, height: 960 });
      expect(half.bright).toEqual(full.bright);
      expect(half.small).toEqual(full.small);
      near(half.sigma.x, full.sigma.x, 1e-9);
      near(half.lod, full.lod, 1e-9);
    }
  });
  it("the bright parts are gathered about two project pixels fine, never finer than the canvas", () => {
    expect(glowPlan(0, TALL, 1, TALL).bright).toEqual({ width: 540, height: 960 });
    expect(glowPlan(1, TALL, 1, TALL).bright).toEqual({ width: 540, height: 960 });
    expect(glowPlan(1, TALL, 0.25, { width: 270, height: 480 }).bright).toEqual({ width: 270, height: 480 });
    // A canvas with several pixels to a project pixel never gathers coarser than four of its own.
    expect(glowPlan(1, TALL, 4, { width: 4320, height: 7680 }).bright).toEqual({ width: 1080, height: 1920 });
    // Always a whole number of canvas pixels to each: a canvas three quarters the size gathers two to one.
    expect(glowPlan(1, TALL, 0.75, { width: 810, height: 1440 }).bright).toEqual({ width: 405, height: 720 });
    expect(glowPlan(1, TALL, 0.6, { width: 648, height: 1152 }).bright).toEqual({ width: 648, height: 1152 });
  });
  it("each pixel gathered is read at the middles of the canvas pixels under it, never between two", () => {
    // Two canvas pixels to one each way: four places, a quarter of the gathered pixel out, which is the middle of each.
    expect(glowPlan(1, TALL, 1, TALL).gather).toBe(0.25);
    // One to one: the pixel itself.
    expect(glowPlan(1, TALL, 0.5, { width: 540, height: 960 }).gather).toBe(0);
    expect(glowPlan(0, TALL, 0.1, { width: 108, height: 192 }).gather).toBe(0);
  });
  it("the blur is as wide as half the reach, about three pixels of a picture made small enough for that", () => {
    const plan = glowPlan(1, TALL, 1, TALL);
    // 86.4 px of reach is a blur 43.2 px wide: 14.4 canvas pixels to each small one.
    expect(plan.small).toEqual({ width: 75, height: 134 });
    near(plan.sigma.x, (43.2 * 75) / 1080, 1e-9);
    near(plan.sigma.y, (43.2 * 134) / 1920, 1e-9);
    expect(plan.sigma.x).toBeGreaterThanOrEqual(GLOW_SIGMA);
    expect(plan.sigma.x).toBeLessThan(GLOW_SIGMA * 1.02);
    near(plan.lod, Math.log2(540 / 75), 1e-9);
  });
  it("a small canvas is never made bigger: the blur is then narrower than three of its pixels", () => {
    const thumb = glowPlan(0, TALL, 0.1, { width: 108, height: 192 });
    expect(thumb.bright).toEqual({ width: 108, height: 192 });
    expect(thumb.small).toEqual({ width: 108, height: 192 });
    near(thumb.sigma.x, 0.81, 1e-9);
    expect(thumb.lod).toBe(0);
    // Down to a canvas of a pixel or two, which still gets sizes it can be drawn at.
    const dot = glowPlan(1, TALL, 1 / 540, { width: 2, height: 4 });
    expect(dot.bright).toEqual({ width: 2, height: 4 });
    expect(dot.small).toEqual({ width: 2, height: 4 });
  });
});

describe("a glow laid over the picture", () => {
  it("is twice the light gathered at full strength", () => {
    expect(GLOW_GAIN).toBe(2);
  });
  it("brightens what is there the way a screen does: never past white, and nothing where there is no light", () => {
    expect(glowOver([0.5, 0.5, 0.5, 1], [0, 0, 0])).toEqual([0.5, 0.5, 0.5, 1]);
    nearAll(glowOver([0.5, 0.2, 0, 1], [0.5, 0.5, 0.5]), [0.75, 0.6, 0.5, 1]);
    nearAll(glowOver([1, 1, 1, 1], [1, 0.3, 0]), [1, 1, 1, 1]);
    nearAll(glowOver([0, 0, 0, 1], [0.2, 0.4, 0.6]), [0.2, 0.4, 0.6, 1]);
  });
  it("lands past the picture's own edge as light alone: as solid as its brightest part, in its own colour", () => {
    nearAll(glowOver([0, 0, 0, 0], [0.5, 0.25, 0]), [0.5, 0.25, 0, 0.5]);
    expect(glowOver([0, 0, 0, 0], [0, 0, 0])).toEqual([0, 0, 0, 0]);
  });
  it("is always a colour a canvas can take: no part brighter than it is solid, nothing past 1", () => {
    const steps = [0, 0.1, 0.5, 0.9, 1];
    for (const a of steps) for (const c of steps) for (const g of steps) for (const g2 of [0, 0.7, 3]) {
      const [r, gr, b, alpha] = glowOver([c * a, c * a * 0.5, 0, a], [g, g2, g * 0.2]);
      for (const part of [r, gr, b]) {
        expect(part).toBeLessThanOrEqual(alpha + 1e-12);
        expect(part).toBeGreaterThanOrEqual(0);
      }
      expect(alpha).toBeLessThanOrEqual(1);
      expect(alpha).toBeGreaterThanOrEqual(a - 1e-12);
    }
  });
});
