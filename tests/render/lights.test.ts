import { afterEach, describe, expect, it, vi } from "vitest";
import { LIMITS } from "@/lib/limits";
import { crossfadeFrom, drawFrame, drawnClips, type Ctx2D, type LayerUse } from "@/lib/render/compositor";
import { FLARE_CORE, FLARE_GLARE, GLARE_FALLOFF, drawLight, flareGhosts, lightShare } from "@/lib/render/lights";
import { thumbnailFrame } from "@/lib/render/thumbnail-frame";
import { Clip, DEFAULT_TRANSFORM, LIGHT_KINDS, effectiveTransform, lightMotes, type LightClip, type LightKind, type TimelineDoc, type Transform } from "@/lib/timeline";
import { video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";

// A 1920 × 1080 frame at 30 frames a second.
const FRAME = { width: 1920, height: 1080, fps: 30 };
const light = (kind: LightKind, extra: Partial<LightClip> = {}): LightClip => ({ id: "l1", type: "light", light: kind, seed: 7, color: "#ffd9a0", start: 0, duration: 300, transform: { ...DEFAULT_TRANSFORM }, ...extra });
// Every canvas call one light makes at one frame, drawn in its own space.
function drawn(clip: LightClip, at: number, opts: { frame?: typeof FRAME; t?: Transform; alpha?: number } = {}): Call[] {
  const { ctx, calls } = fakeCtx();
  drawLight(ctx, opts.frame ?? FRAME, clip, at, opts.t ?? clip.transform, opts.alpha);
  return calls;
}
const named = (calls: Call[], name: string) => calls.filter((call) => call[0] === name);
const FIELDS = ["dust", "sparks", "embers", "snow", "bokeh"] as const;

describe("what differs from mote to mote", () => {
  it("is a share from 0 up to 1, the same for the same seed, mote and channel", () => {
    for (let i = 0; i < 200; i++) {
      const share = lightShare(7, i, i % 5);
      expect(share).toBeGreaterThanOrEqual(0);
      expect(share).toBeLessThan(1);
      expect(lightShare(7, i, i % 5)).toBe(share);
    }
    expect(lightShare(7, 0, 0)).not.toBe(lightShare(8, 0, 0));
    expect(lightShare(7, 0, 0)).not.toBe(lightShare(7, 1, 0));
    expect(lightShare(7, 0, 0)).not.toBe(lightShare(7, 0, 1));
  });

  it("never changes: a saved project's lights keep their scatter", () => {
    expect([0, 1, 2, 3].map((i) => Number(lightShare(7, i, 1).toFixed(6)))).toEqual([0.395386, 0.077651, 0.841087, 0.382101]);
    expect(Number(lightShare(999_999, 599, 14).toFixed(6))).toBe(0.392281);
  });
});

describe("a light's drawing", () => {
  it("is the same picture every time for the same clip and frame", () => {
    for (const kind of LIGHT_KINDS) expect(drawn(light(kind), 45), kind).toEqual(drawn(light(kind), 45));
  });

  it("moves on from frame to frame, and holds still at a speed of 0", () => {
    for (const kind of LIGHT_KINDS) {
      expect(drawn(light(kind), 45), kind).not.toEqual(drawn(light(kind), 46));
      expect(drawn(light(kind, { speed: 0 }), 45), kind).toEqual(drawn(light(kind, { speed: 0 }), 200));
    }
  });

  it("is another scatter with another seed", () => {
    for (const kind of LIGHT_KINDS) expect(drawn(light(kind, { seed: 8 }), 45), kind).not.toEqual(drawn(light(kind), 45));
  });

  it("starts further into its motion by its `in`, so the halves of a split draw what the whole did", () => {
    for (const kind of LIGHT_KINDS) {
      const whole = light(kind, { speed: 1.5 });
      // 40 frames at 150% is 60 frames into its motion.
      const right = light(kind, { speed: 1.5, start: 40, duration: 260, in: 60 });
      expect(drawn(right, 40), kind).toEqual(drawn(whole, 40));
      expect(drawn(right, 97), kind).toEqual(drawn(whole, 97));
    }
  });

  it("runs at the same rate at any frame rate", () => {
    for (const kind of LIGHT_KINDS) expect(drawn(light(kind), 90, { frame: { ...FRAME, fps: 60 } }), kind).toEqual(drawn(light(kind), 45));
  });

  it("sets no blend, filter or shadow of its own: the compositor decides how it joins the frame", () => {
    for (const kind of LIGHT_KINDS) {
      const sets = drawn(light(kind, { color2: "#7fb4ff" }), 45).map(([name]) => name).filter((name) => name.startsWith("set "));
      expect([...new Set(sets)].sort(), kind).toEqual(["set fillStyle", "set globalAlpha"]);
    }
  });

  it("draws every part at the opacity it is handed, on top of its own", () => {
    for (const kind of LIGHT_KINDS) {
      const full = named(drawn(light(kind), 45), "set globalAlpha").map((call) => call[1] as number);
      const half = named(drawn(light(kind), 45, { alpha: 0.5 }), "set globalAlpha").map((call) => call[1] as number);
      expect(half.length, kind).toBe(full.length);
      half.forEach((alpha, i) => expect(alpha).toBeCloseTo(full[i] * 0.5));
      expect(Math.max(...full), kind).toBeLessThanOrEqual(1);
    }
  });

  it("uses its one colour throughout, and its second colour too once it has one", () => {
    const fills = (calls: Call[]) => new Set(named(calls, "set fillStyle").map((call) => call[1]).filter((fill): fill is string => typeof fill === "string"));
    for (const kind of FIELDS) {
      expect([...fills(drawn(light(kind), 45))], kind).toEqual(["#ffd9a0"]);
      expect([...fills(drawn(light(kind, { color2: "#7fb4ff" }), 45))].sort(), kind).toEqual(["#7fb4ff", "#ffd9a0"]);
    }
  });
});

describe("a field of motes", () => {
  // With no OffscreenCanvas to keep a sprite on, a mote is one plain dot; a speck of dust is two (halo and heart) or
  // one (out of focus), an ember three (glow, body, heart) and a spark a dot and a streak.
  const dots = (kind: (typeof FIELDS)[number], extra: Partial<LightClip> = {}, at = 45) => named(drawn(light(kind, extra), at), "arc");
  const PER_MOTE = { dust: 2, snow: 1, bokeh: 1, embers: 3, sparks: 1 };

  it("has as many motes as its density asks for, none at 0 and never more than the limit", () => {
    for (const kind of FIELDS) {
      expect(dots(kind, { density: 0 }), kind).toEqual([]);
      expect(dots(kind, { density: 1 }).length, kind).toBeLessThanOrEqual(lightMotes({ light: kind, density: 1 }) * PER_MOTE[kind]);
      expect(lightMotes({ light: kind, density: 1 }), kind).toBeLessThanOrEqual(LIMITS.lightMotes);
    }
    // Every flake of snow is drawn, wherever it is.
    expect(dots("snow", { density: 1 })).toHaveLength(LIMITS.lightMotes);
    expect(dots("snow")).toHaveLength(300);
    expect(dots("bokeh")).toHaveLength(24);
  });

  it("keeps its motes within a little of the frame, from its middle", () => {
    for (const kind of ["dust", "snow", "embers", "bokeh"] as const) {
      for (const at of [0, 45, 900]) {
        for (const [, x, y, r] of dots(kind, {}, at) as [string, number, number, number][]) {
          expect(Math.abs(x), kind).toBeLessThanOrEqual(960 + 1080 * 0.2);
          expect(Math.abs(y), kind).toBeLessThanOrEqual(540 + 1080 * 0.2);
          expect(r).toBeGreaterThan(0);
        }
      }
    }
  });

  it("grows its motes with its size and leaves them where they were", () => {
    const small = dots("dust") as [string, number, number, number][];
    const large = dots("dust", { size: 2 }) as [string, number, number, number][];
    expect(large).toHaveLength(small.length);
    // Dust wanders a field a little larger than its motes, so only their size is compared.
    large.forEach(([, , , r], i) => expect(r).toBeCloseTo(small[i][3] * 2));
  });

  it("snow falls: straight down at an angle of 0, and to the side its angle turns it", () => {
    const fall = (angle: number) => {
      const before = dots("snow", { angle }, 30) as [string, number, number][];
      const after = dots("snow", { angle }, 31) as [string, number, number][];
      // Flakes that did not come back in at the far side between the two frames.
      const moved = before.map(([, x, y], i) => ({ dx: after[i][1] - x, dy: after[i][2] - y })).filter(({ dx, dy }) => Math.abs(dx) < 200 && Math.abs(dy) < 200);
      return { dx: moved.reduce((sum, m) => sum + m.dx, 0) / moved.length, dy: moved.reduce((sum, m) => sum + m.dy, 0) / moved.length };
    };
    expect(fall(0).dy).toBeGreaterThan(1);
    expect(Math.abs(fall(0).dx)).toBeLessThan(0.5);
    // Clockwise from straight down is towards the left.
    expect(fall(30).dx).toBeLessThan(-1);
    expect(fall(-30).dx).toBeGreaterThan(1);
  });

  it("embers rise, and are brightest low in the frame", () => {
    const calls = (at: number) => drawn(light("embers", { density: 1 }), at);
    const bodies = (at: number) => (named(calls(at), "arc") as [string, number, number, number][]).filter((_, i) => i % 3 === 1);
    const before = bodies(30);
    const after = bodies(31);
    const rises = before.map(([, , y], i) => after[i][2] - y).filter((dy) => Math.abs(dy) < 200);
    expect(rises.reduce((sum, dy) => sum + dy, 0) / rises.length).toBeLessThan(-0.5);
    // The top half of the frame holds fewer still alight than the bottom half.
    expect(before.filter(([, , y]) => y < 0).length).toBeLessThan(before.filter(([, , y]) => y > 0).length);
  });

  it("embers rise from the lower part of their field, not over the whole of it: most of their light is in its lowest third, and almost none in its top", () => {
    // Each body's light: the opacity set just before it is drawn.
    const light3 = (at: number) => {
      const calls = drawn(light("embers"), at);
      const lit: { y: number; alpha: number }[] = [];
      let alpha = 0;
      let n = 0;
      for (const call of calls) {
        if (call[0] === "set globalAlpha") alpha = call[1] as number;
        if (call[0] === "arc" && n++ % 3 === 1) lit.push({ y: call[2] as number, alpha });
      }
      return lit;
    };
    let low = 0;
    let top = 0;
    let all = 0;
    for (let at = 0; at < 300; at += 15) {
      for (const { y, alpha } of light3(at)) {
        all += alpha;
        if (y > 540 / 3) low += alpha;
        if (y < -540 / 3) top += alpha;
      }
    }
    expect(low / all).toBeGreaterThan(0.6);
    expect(top / all).toBeLessThan(0.05);
    // They are born in the lowest part: none is ever below the field's foot, and the youngest are all low.
    for (let at = 0; at < 300; at += 15) for (const { y } of light3(at)) expect(y).toBeLessThanOrEqual(540 + 1080 * 0.05 + 1e-6);
  });

  it("embers are drawn about the clip's own place, so its y and its scale choose where they rise from", () => {
    // In the light's own space they rise from the same place whatever the transform; the compositor moves and scales
    // that space to the clip (the field's foot follows y, its height follows the scale).
    expect(drawn(light("embers"), 45, { t: { ...DEFAULT_TRANSFORM, y: 0.3, scale: 0.5 } })).toEqual(drawn(light("embers"), 45));
  });

  it("dust is lit motes: a soft halo round a hot heart, of varied brightness, and a few out of focus, wide and faint", () => {
    const calls = drawn(light("dust", { density: 1 }), 45);
    // Each dot comes after the opacity it is drawn at.
    const parts: { r: number; alpha: number }[] = [];
    let alpha = 0;
    for (const call of calls) {
      if (call[0] === "set globalAlpha") alpha = call[1] as number;
      if (call[0] === "arc") parts.push({ r: call[3] as number, alpha });
    }
    const motes = lightMotes({ light: "dust", density: 1 });
    // In focus a halo and a heart, out of focus one blur: about one in eight is out of focus.
    const blurs = motes * 2 - parts.length;
    expect(blurs).toBeGreaterThan(motes * 0.06);
    expect(blurs).toBeLessThan(motes * 0.2);
    // The hearts' brightness runs from faint to bright: the brightest is more than three times the faintest.
    const hearts = parts.filter((_, i) => i > 0 && parts[i - 1].r > parts[i].r * 2).map((part) => part.alpha);
    expect(hearts.length).toBeGreaterThan(motes * 0.7);
    expect(Math.max(...hearts) / Math.min(...hearts)).toBeGreaterThan(3);
  });
  it("never pops a mote in or out where it can be seen: one goes round its field only wholly off the frame", () => {
    // How far each look's sprite reaches, as a share of the plain dot drawn in its place here.
    const REACH = { soft: 1 / 0.5, disc: 1 / 0.9 };
    const cases: [(typeof FIELDS)[number], Partial<LightClip>, number][] = [
      ["snow", { density: 0.8, angle: 15 }, REACH.soft],
      ["snow", { density: 0.8, angle: 45 }, REACH.soft],
      ["snow", { density: 0.8, angle: -30, size: 0.3 }, REACH.soft],
      ["dust", { density: 1, size: 0.1 }, REACH.soft],
      ["dust", { density: 1, angle: 70, size: 0.4 }, REACH.soft],
      ["bokeh", { density: 1, angle: 30, size: 0.1 }, REACH.disc],
    ];
    const W = FRAME.width / 2;
    const H = FRAME.height / 2;
    // Some of it on the frame, by more than a hair.
    const seen = (x: number, y: number, r: number) => Math.abs(x) - r < W - 0.5 && Math.abs(y) - r < H - 0.5;
    for (const [kind, extra, reach] of cases) {
      const frames = Array.from({ length: 300 }, (_, at) => (dots(kind, extra, at) as [string, number, number, number][]).map(([, x, y, r]) => ({ x, y, r: r * reach })));
      const pops: string[] = [];
      let rounds = 0;
      for (let at = 2; at < frames.length - 1; at++) {
        frames[at].forEach((now, i) => {
          const [before, earlier, next] = [frames[at - 1][i], frames[at - 2][i], frames[at + 1][i]];
          if (Math.abs(now.x - before.x) < W && Math.abs(now.y - before.y) < H) return;
          rounds++;
          // It went round between the two frames. Where it was going, one step on from before, and where it came in
          // from, one step back from now, must both be off the frame.
          if (seen(2 * before.x - earlier.x, 2 * before.y - earlier.y, before.r)) pops.push(`out at ${at}, mote ${i}`);
          if (seen(2 * now.x - next.x, 2 * now.y - next.y, now.r)) pops.push(`in at ${at}, mote ${i}`);
        });
      }
      expect(pops, `${kind} ${JSON.stringify(extra)}`).toEqual([]);
      expect(rounds, `${kind} ${JSON.stringify(extra)} goes round`).toBeGreaterThan(5);
    }
  });

  it("sparks are thrown from the lower part of the frame and die: each is drawn only while it lasts", () => {
    const streaks = named(drawn(light("sparks", { density: 1 }), 45), "translate") as [string, number, number][];
    expect(streaks.length).toBeGreaterThan(40);
    expect(streaks.length).toBeLessThanOrEqual(lightMotes({ light: "sparks", density: 1 }));
    // Most are still in the lower half: they start there, rise a way and fall back.
    expect(streaks.filter(([, , y]) => y > 0).length).toBeGreaterThan(streaks.length * 0.6);
  });
});

describe("a spark's flight", () => {
  it("is thrown, slows and falls back: straight across, and pulled down evenly, frame after frame", () => {
    // One spark alone, so each frame's streak is its own.
    const one = light("sparks", { density: 1 / 200 });
    const at = Array.from({ length: 90 }, (_, frame) => (named(drawn(one, frame), "translate") as [string, number, number][])[0]);
    let flights = 0;
    for (let frame = 2; frame < at.length; frame++) {
      const [a, b, c] = [at[frame - 2], at[frame - 1], at[frame]];
      if (!a || !b || !c) continue;
      // Within one life it moves evenly sideways; a jump is the next spark, thrown from somewhere else.
      if (Math.abs(c[1] - b[1] - (b[1] - a[1])) > 1e-6) continue;
      flights++;
      // Its fall gathers by the same amount each frame: a frame height and a half a second, each second, at 30 fps.
      expect(c[2] - b[2] - (b[2] - a[2])).toBeCloseTo((1080 * 1.5) / 900);
    }
    expect(flights).toBeGreaterThan(40);
    // And it does go up first: somewhere it is higher than where it was two frames before.
    expect(at.some((now, frame) => frame >= 2 && now && at[frame - 2] && now[2] < at[frame - 2][2] - 5)).toBe(true);
  });
});

describe("a lens flare", () => {
  const glows = (calls: Call[]) => named(calls, "createRadialGradient") as [string, number, number, number, number, number, number][];
  // The glare, the streak in two parts and the core: no spikes.
  const AT_SOURCE = 4;

  it("has a glare, a core, a streak and as many rings as its density asks for", () => {
    expect(glows(drawn(light("flare", { density: 0 }), 0))).toHaveLength(AT_SOURCE);
    expect(glows(drawn(light("flare"), 0))).toHaveLength(AT_SOURCE + 6);
    expect(glows(drawn(light("flare", { density: 1 }), 0))).toHaveLength(AT_SOURCE + 12);
    // Everything at the source is drawn around 0, 0: the context already stands there.
    for (const [, x, y] of glows(drawn(light("flare", { density: 0 }), 0))) expect([x, y]).toEqual([0, 0]);
    // Only the streak is turned: there are no spikes crossing it.
    expect(named(drawn(light("flare", { density: 0 }), 0), "rotate")).toHaveLength(2);
  });

  it("keeps its white core small and its glare's falloff smooth, so it does not white out what is under it", () => {
    const [glare, , , core] = glows(drawn(light("flare", { density: 0, speed: 0 }), 0));
    // A share of the frame's shorter side (1080 here), give or take its shimmer.
    expect(core[6] / 1080).toBeGreaterThan(FLARE_CORE * 0.9);
    expect(core[6] / 1080).toBeLessThan(FLARE_CORE * 1.1);
    expect(FLARE_CORE).toBeLessThanOrEqual(0.04);
    expect(glare[6] / 1080).toBeCloseTo(FLARE_GLARE, 1);
    // From its middle to nothing at its edge, always falling, in steps that themselves shrink: no ring in it.
    expect(GLARE_FALLOFF[0]).toEqual([0, 0.5]);
    expect(GLARE_FALLOFF.at(-1)).toEqual([1, 0]);
    for (let i = 1; i < GLARE_FALLOFF.length; i++) {
      expect(GLARE_FALLOFF[i][1]).toBeLessThan(GLARE_FALLOFF[i - 1][1]);
      if (i > 1) expect(GLARE_FALLOFF[i - 1][1] - GLARE_FALLOFF[i][1]).toBeLessThan(GLARE_FALLOFF[i - 2][1] - GLARE_FALLOFF[i - 1][1] + 1e-9);
    }
  });

  it("varies its ghosts: sizes from small to large, tinted towards one colour or the other, soft, disc and hoop, and one rainbow edge past the middle", () => {
    for (const seed of [7, 11, 2718, 999_999]) {
      const ghosts = flareGhosts(seed, 12, 0);
      expect(ghosts).toHaveLength(12);
      // The first is the faint halo round the source.
      expect(ghosts[0]).toMatchObject({ along: 0, look: "halo" });
      const rest = ghosts.slice(1);
      const sizes = rest.map((ghost) => ghost.r);
      expect(Math.max(...sizes) / Math.min(...sizes), `${seed}`).toBeGreaterThan(3);
      for (const ghost of rest) expect(ghost.tint <= 0.3 || ghost.tint >= 0.7, `${seed}`).toBe(true);
      expect(new Set(rest.map((ghost) => ghost.look)).size, `${seed}`).toBeGreaterThanOrEqual(3);
      const rainbow = rest.filter((ghost) => ghost.look === "rainbow");
      expect(rainbow, `${seed}`).toHaveLength(1);
      expect(rainbow[0].along).toBeGreaterThan(1);
      // The small ones are the bright ones.
      const smallest = rest.reduce((a, b) => (b.r < a.r ? b : a));
      const largest = rest.filter((ghost) => ghost.look !== "rainbow").reduce((a, b) => (b.r > a.r ? b : a));
      expect(smallest.alpha).toBeGreaterThan(largest.alpha);
    }
    // The same every time for the same seed and moment.
    expect(flareGhosts(7, 12, 1.5)).toEqual(flareGhosts(7, 12, 1.5));
  });

  it("draws its rainbow edge in red, green and blue, and every other ghost in a mix of its own two colours", () => {
    const stops = (calls: Call[]) => named(calls, "set fillStyle").map((call) => call[1]).filter((fill): fill is { stops: [number, string][] } => typeof fill === "object" && fill !== null && "stops" in fill);
    const fills = stops(drawn(light("flare", { density: 1, color: "#ffe2b8", color2: "#7fb4ff" }), 0));
    const rainbow = fills.filter((fill) => fill.stops.some(([, color]) => color.startsWith("rgba(255, 90, 90")));
    expect(rainbow).toHaveLength(1);
    expect(rainbow[0].stops.map(([, color]) => color.slice(0, 16))).toEqual(expect.arrayContaining(["rgba(255, 90, 90", "rgba(90, 255, 14", "rgba(90, 140, 25"]));
  });

  it("strings its rings along the line from the source through the middle of the frame and out the far side", () => {
    const t = { ...DEFAULT_TRANSFORM, x: 0.25, y: 0.25 };
    // The middle of the frame, from a source a quarter of the way in: 480 across and 270 down.
    const rings = glows(drawn(light("flare", { density: 1 }), 0, { t })).slice(AT_SOURCE + 1);
    expect(rings).toHaveLength(11);
    const along = rings.map(([, x, y]) => {
      expect(y / x).toBeCloseTo(270 / 480);
      return x / 480;
    });
    expect(Math.min(...along)).toBeGreaterThan(0.2);
    expect(Math.max(...along)).toBeGreaterThan(1.5);
    expect(Math.max(...along)).toBeLessThan(2.4);
  });

  it("keeps the rings on that line when the clip is turned or scaled, since the lens has not moved", () => {
    const plain = glows(drawn(light("flare"), 0, { t: { ...DEFAULT_TRANSFORM, x: 0.25, y: 0.5 } })).slice(AT_SOURCE + 1);
    const turned = glows(drawn(light("flare"), 0, { t: { ...DEFAULT_TRANSFORM, x: 0.25, y: 0.5, rotation: 90, scale: 2 } })).slice(AT_SOURCE + 1);
    plain.forEach(([, x, y], i) => {
      expect(y).toBeCloseTo(0);
      // Turned a quarter clockwise and drawn twice as large, the same place on the frame is up its own y, half as far.
      expect(turned[i][1]).toBeCloseTo(0);
      expect(turned[i][2]).toBeCloseTo(-x / 2);
    });
  });

  it("lays its streak flat at an angle of 0 and turns it with the angle", () => {
    const turns = (angle: number) => (named(drawn(light("flare", { angle, density: 0 }), 0), "rotate") as [string, number][]).map(([, turn]) => turn);
    expect(turns(0).slice(0, 2)).toEqual([0, 0]);
    expect(turns(30)[0]).toBeCloseTo(Math.PI / 6);
  });
});

describe("light rays", () => {
  const beams = (calls: Call[]) => (named(calls, "rotate") as [string, number][]).map(([, turn]) => turn);

  it("are a fan of beams from the source, three at the fewest, over a wash that fills the fan", () => {
    expect(beams(drawn(light("rays", { density: 0 }), 0))).toHaveLength(1 + 3);
    expect(beams(drawn(light("rays"), 0))).toHaveLength(1 + 9);
    expect(beams(drawn(light("rays", { density: 1 }), 0))).toHaveLength(1 + 15);
    // Each beam is a wedge from the source.
    expect(named(drawn(light("rays"), 0), "moveTo")).toEqual(Array.from({ length: 10 }, () => ["moveTo", 0, 0]));
  });

  it("point down at an angle of 0, and where the angle turns them", () => {
    const mean = (turns: number[]) => turns.reduce((sum, turn) => sum + turn, 0) / turns.length;
    const down = beams(drawn(light("rays", { density: 1 }), 0));
    expect(mean(down)).toBeCloseTo(Math.PI / 2, 1);
    for (const turn of down) expect(Math.abs(turn - Math.PI / 2)).toBeLessThan(0.75);
    expect(mean(beams(drawn(light("rays", { density: 1, angle: 40 }), 0)))).toBeCloseTo(Math.PI / 2 + (40 * Math.PI) / 180, 1);
  });

  it("reach further with a larger size", () => {
    const reach = (size: number) => Math.max(...(named(drawn(light("rays", { size }), 0), "lineTo") as [string, number, number][]).map(([, x]) => x));
    expect(reach(2)).toBeCloseTo(reach(1) * 2);
  });
});

describe("a light leak", () => {
  const patches = (calls: Call[]) => named(calls, "translate") as [string, number, number][];

  it("is two to four patches, each with a hotter heart", () => {
    expect(patches(drawn(light("leak", { density: 0 }), 0))).toHaveLength(2 * 2);
    expect(patches(drawn(light("leak"), 0))).toHaveLength(3 * 2);
    expect(patches(drawn(light("leak", { density: 1 }), 0))).toHaveLength(4 * 2);
  });

  it("comes in over the left edge, and over the edge its angle turns it to", () => {
    for (const at of [0, 45, 300, 900]) {
      for (const [, x] of patches(drawn(light("leak", { density: 1 }), at))) expect(x).toBeLessThan(-960 + 1080 * 0.9);
      // A quarter turn clockwise: it travels down, in over the top edge.
      for (const [, , y] of patches(drawn(light("leak", { density: 1, angle: 90 }), at))) expect(y).toBeLessThan(-540 + 1920 * 0.9);
    }
    const left = patches(drawn(light("leak"), 0)).map(([, x]) => x);
    expect(Math.max(...left)).toBeLessThan(0);
  });
});

describe("a mote's sprite", () => {
  afterEach(() => vi.unstubAllGlobals());

  // An OffscreenCanvas that only counts: how many were made, and the pixels each was given.
  function countCanvases() {
    const made: { width: number; height: number; data: Uint8ClampedArray | null }[] = [];
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        own: { width: number; height: number; data: Uint8ClampedArray | null };
        constructor(width: number, height: number) {
          this.own = { width, height, data: null };
          made.push(this.own);
        }
        getContext() {
          return {
            createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
            putImageData: (pixels: { data: Uint8ClampedArray }) => (this.own.data = pixels.data),
          };
        }
      },
    );
    return made;
  }

  it("is made once for a look and a colour, and stamped for every mote, on this frame and the next", () => {
    const made = countCanvases();
    const calls = drawn(light("snow", { color: "#a1b2c3", color2: "#c3b2a1" }), 0);
    expect(made).toHaveLength(2);
    expect(named(calls, "drawImage")).toHaveLength(300);
    expect(named(calls, "arc")).toEqual([]);
    drawn(light("snow", { color: "#a1b2c3", color2: "#c3b2a1" }), 1);
    drawn(light("snow", { color: "#a1b2c3" }), 1);
    expect(made).toHaveLength(2);
    // Another look in the same colour is another sprite.
    drawn(light("bokeh", { color: "#a1b2c3" }), 1);
    expect(made).toHaveLength(3);
  });

  it("gives dust a hot heart: its motes are stamped from a soft dot and from a dot with a white heart", () => {
    const made = countCanvases();
    drawn(light("dust", { color: "#d0a070" }), 0);
    // The soft dot and the hot one, in the one colour.
    expect(made).toHaveLength(2);
    // In the middle, one is the colour itself and the other near white.
    const middles = made.map(({ data }) => [...data!.slice((32 * 64 + 32) * 4, (32 * 64 + 32) * 4 + 3)]);
    expect(middles).toContainEqual([0xd0, 0xa0, 0x70]);
    expect(middles.some(([r, g, b]) => r > 245 && g > 240 && b > 230)).toBe(true);
  });

  it("is a soft dot of the light's colour: solid in the middle, gone at its rim", () => {
    const made = countCanvases();
    drawn(light("snow", { color: "#40c080", density: 0.01 }), 0);
    const [{ width, height, data }] = made;
    expect([width, height]).toEqual([64, 64]);
    const at = (x: number, y: number) => [...data!.slice((y * width + x) * 4, (y * width + x) * 4 + 4)];
    expect(at(32, 32)).toEqual([0x40, 0xc0, 0x80, 255]);
    expect(at(0, 32)[3]).toBe(0);
    expect(at(0, 0)[3]).toBe(0);
    expect(at(48, 32)[3]).toBeGreaterThan(40);
    expect(at(48, 32)[3]).toBeLessThan(160);
  });

  it("keeps a few dozen sprites and lets the oldest go, so a colour dragged through a picker cannot pile them up", () => {
    const made = countCanvases();
    const shade = (n: number) => `#0000${n.toString(16).padStart(2, "0")}`;
    for (let n = 0; n < 60; n++) drawn(light("snow", { color: shade(n), density: 0.01 }), 0);
    expect(made).toHaveLength(60);
    // The newest are still kept; the first was let go and is made again.
    drawn(light("snow", { color: shade(59), density: 0.01 }), 0);
    expect(made).toHaveLength(60);
    drawn(light("snow", { color: shade(0), density: 0.01 }), 0);
    expect(made).toHaveLength(61);
  });
});

describe("a light on the frame", () => {
  type Layer = { ctx: Ctx2D; calls: Call[]; canvas: unknown };
  // A project with an overlay track over its video track: v1, o1, t1, cap, a1.
  function project(lights: Clip[], videos: Clip[] = []): TimelineDoc {
    const d = docWithCaptions("short_9x16");
    d.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: lights });
    d.tracks[0].clips = videos;
    return d;
  }
  // Draws a frame of it, handing out a layer for each use asked for (or none at all).
  function frameOf(d: TimelineDoc, at: number, layered = true) {
    const onFrame = fakeCtx();
    (onFrame.ctx as unknown as { canvas: unknown }).canvas = { width: 1080, height: 1920 };
    onFrame.calls.length = 0;
    const layers = new Map<LayerUse, Layer>();
    const asked: LayerUse[] = [];
    drawFrame(onFrame.ctx, d, at, {
      finish: null,
      makeLayer: (width, height, use) => {
        asked.push(use);
        if (!layered) return null;
        if (!layers.has(use)) {
          const made = fakeCtx();
          const canvas = { width, height, use };
          (made.ctx as unknown as { canvas: unknown }).canvas = canvas;
          made.calls.length = 0;
          layers.set(use, { ...made, canvas });
        }
        return layers.get(use)!.ctx;
      },
    });
    return { onFrame: onFrame.calls, layers, asked };
  }
  const flare = (extra: Record<string, unknown> = {}) => light("flare", { duration: 60, density: 0, ...extra } as Partial<LightClip>) as Clip;

  it("is painted on a layer of its own, where its parts add up, and joins the frame once with the clip's opacity and blend", () => {
    const { onFrame, layers, asked } = frameOf(project([flare({ blend: "screen", transform: { ...DEFAULT_TRANSFORM, x: 0.25, y: 0.5, opacity: 0.8 } })]), 10);
    expect(asked).toEqual(["light"]);
    const layer = layers.get("light")!;
    expect(onFrame).toEqual([
      ["set fillStyle", "#000000"],
      ["fillRect", 0, 0, 1080, 1920],
      ["save"],
      ["set globalAlpha", 0.8],
      ["set globalCompositeOperation", "screen"],
      ["translate", 270, 960],
      ["rotate", 0],
      ["scale", 1, 1],
      ["save"],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["drawImage", layer.canvas, 0, 0],
      ["restore"],
      ["restore"],
    ]);
    expect(layer.calls.slice(0, 5)).toEqual([["save"], ["setTransform", 1, 0, 0, 1, 0, 0], ["clearRect", 0, 0, 1080, 1920], ["setTransform", expect.anything()], ["set globalCompositeOperation", "lighter"]]);
    expect(layer.calls.at(-1)).toEqual(["restore"]);
    // On its layer every part is drawn at its own opacity alone.
    expect(named(layer.calls, "createRadialGradient")).toHaveLength(4);
    expect(Math.max(...named(layer.calls, "set globalAlpha").map((call) => call[1] as number))).toBe(1);
  });

  it("with no blend of its own it joins the frame as any picture does", () => {
    const { onFrame } = frameOf(project([flare()]), 10);
    expect(named(onFrame, "set globalCompositeOperation")).toEqual([]);
    expect(named(onFrame, "drawImage")).toHaveLength(1);
  });

  it("with no layer to be had it is drawn straight onto the frame, each part at the clip's opacity", () => {
    const { onFrame, asked } = frameOf(project([flare({ blend: "screen", transform: { ...DEFAULT_TRANSFORM, opacity: 0.5 } })]), 10, false);
    expect(asked).toEqual(["light"]);
    expect(named(onFrame, "createRadialGradient")).toHaveLength(4);
    expect(named(onFrame, "set globalCompositeOperation")).toEqual([["set globalCompositeOperation", "screen"]]);
    expect(Math.max(...named(onFrame, "set globalAlpha").map((call) => call[1] as number))).toBe(0.5);
  });

  it("fades with its transition and moves with its keyframes like any clip", () => {
    const faded = frameOf(project([flare({ transitionIn: { kind: "fade", frames: 10 } })]), 4).onFrame;
    expect(named(faded, "set globalAlpha")).toEqual([["set globalAlpha", 0.5]]);
    const moved = frameOf(project([flare({ keyframes: { x: [{ at: 0, value: 0 }, { at: 20, value: 1 }], scale: [{ at: 0, value: 1 }, { at: 20, value: 3 }] } })]), 10).onFrame;
    expect(named(moved, "translate")).toEqual([["translate", 540, 960]]);
    expect(named(moved, "scale")).toEqual([["scale", 2, 2]]);
  });

  it("whips across the frame smeared, like any clip: drawn on its layer, then spread along its move", () => {
    const { layers, asked, onFrame } = frameOf(project([flare({ transitionIn: { kind: "whip", frames: 10, direction: "right" } })]), 4);
    expect(asked).toEqual(["motion", "motion-spread", "light"]);
    // The light joins the layer being smeared, plain; the frame gets it only as the finished smear.
    expect(named(layers.get("motion")!.calls, "drawImage")[0]).toEqual(["drawImage", layers.get("light")!.canvas, 0, 0]);
    expect(named(onFrame, "translate")).toEqual([]);
    expect(named(onFrame, "drawImage")).toHaveLength(1);
  });

  it("wipes and blurs in like any clip: its light joins the wipe's or the blur's layer plain, and the frame gets it once, with the light's opacity and blend", () => {
    const opaque = { blend: "screen", transform: { ...DEFAULT_TRANSFORM, opacity: 0.8 } };
    for (const transitionIn of [{ kind: "wipe", frames: 10, direction: "right" }, { kind: "iris", frames: 10 }, { kind: "blur", frames: 10 }]) {
      const use: LayerUse = transitionIn.kind === "blur" ? "blur" : "wipe";
      const { layers, asked, onFrame } = frameOf(project([flare({ ...opaque, transitionIn })]), 4);
      expect(asked, transitionIn.kind).toEqual([use, "light"]);
      const under = layers.get(use)!.calls;
      // Painted whole on the light's layer, which is laid on the transition's layer at full strength.
      expect(named(under, "drawImage")[0], transitionIn.kind).toEqual(["drawImage", layers.get("light")!.canvas, 0, 0]);
      expect(named(under, "set globalAlpha").filter((call) => call[1] !== 1), transitionIn.kind).toEqual([]);
      // The frame draws the transition's layer alone, at the light's own opacity (half way through a blur's fade, half of
      // it, as a fade's frame 4 of 10 is) and blend.
      expect(named(onFrame, "drawImage"), transitionIn.kind).toEqual([["drawImage", layers.get(use)!.canvas, 0, 0]]);
      expect(named(onFrame, "set globalCompositeOperation"), transitionIn.kind).toEqual([["set globalCompositeOperation", "screen"]]);
      const alpha = named(onFrame, "set globalAlpha").map((call) => call[1] as number);
      expect(alpha, transitionIn.kind).toHaveLength(1);
      expect(alpha[0], transitionIn.kind).toBeCloseTo(transitionIn.kind === "blur" ? 0.8 * 0.5 : 0.8, 6);
    }
  });

  it("asks for no layer, and costs nothing, in a project that has no light", () => {
    expect(frameOf(project([], [video("c1", 0, 30)]), 10).asked).toEqual([]);
    // Nor at a frame its light is not on.
    expect(frameOf(project([flare()], [video("c1", 0, 300)]), 200).asked).toEqual([]);
  });

  it("is never the clip a crossfade blends from", () => {
    const d = project([]);
    const next = video("c2", 60, 60, { transitionIn: { kind: "crossfade", frames: 10 } });
    d.tracks[0].clips = [flare(), next];
    expect(crossfadeFrom(d.tracks[0], next)).toBeNull();
    expect(drawnClips(d, 62).map(({ clip, tail }) => `${clip.id}${tail ? " tail" : ""}`)).toEqual(["c2"]);
    // A video in the same place is one.
    d.tracks[0].clips = [video("c1", 0, 60), next];
    expect(crossfadeFrom(d.tracks[0], next)?.id).toBe("c1");
  });

  it("is never the frame a project's thumbnail shows", () => {
    expect(thumbnailFrame(project([flare()]))).toBe(0);
    expect(thumbnailFrame(project([flare()], [video("c1", 90, 300)]))).toBe(120);
  });

  it("nor is a nest that holds only lights, while a nest with a picture in it still is", () => {
    const nestOf = (clips: Clip[]) =>
      ({
        id: "n1",
        type: "nest",
        start: 0,
        duration: 90,
        in: 0,
        volume: 1,
        transform: { ...DEFAULT_TRANSFORM },
        tracks: [{ id: "no", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips }],
      }) as unknown as Clip;
    const lights = nestOf([flare({ duration: 90 }), light("snow", { id: "l2", start: 0, duration: 90 })]);
    expect(thumbnailFrame(project([lights], [video("c1", 300, 90)]))).toBe(330);
    expect(thumbnailFrame(project([nestOf([flare({ duration: 90 }), video("c9", 0, 90)])], [video("c1", 300, 90)]))).toBe(30);
  });

  it("drawn at no size shows nothing, and hands the canvas no number it cannot take", () => {
    // A curve that dips: the scale is 0.5 at frame 0, exactly 0 at frame 1 and 1 from frame 2.
    const dipping = (x: number, y: number) =>
      flare({ density: 1, transform: { ...DEFAULT_TRANSFORM, x, y }, keyframes: { scale: [{ at: 0, value: 0.5, curve: [1 / 3, -1.5, 2 / 3, -1.5] }, { at: 2, value: 1 }] } });
    expect(Clip.safeParse(dipping(0.25, 0.3)).success).toBe(true);
    expect(effectiveTransform(dipping(0.25, 0.3), 1).scale).toBe(0);
    const everyGradient = (drawn: ReturnType<typeof frameOf>) => [drawn.onFrame, ...[...drawn.layers.values()].map((layer) => layer.calls)].flatMap((calls) => named(calls, "createRadialGradient"));
    // Off the middle, the rings would be worked back to no end; at the middle, to no number at all.
    for (const [x, y] of [[0.25, 0.3], [0.5, 0.5]]) {
      for (const layered of [true, false]) {
        const flat = frameOf(project([dipping(x, y)]), 1, layered);
        expect(everyGradient(flat).flatMap(([, ...numbers]) => numbers).every((n) => Number.isFinite(n)), `${x}, ${y}`).toBe(true);
        expect(everyGradient(flat)).toEqual([]);
        // Either side of that frame it is drawn as ever.
        expect(everyGradient(frameOf(project([dipping(x, y)]), 0, layered))).toHaveLength(4 + 12);
        expect(everyGradient(frameOf(project([dipping(x, y)]), 2, layered))).toHaveLength(4 + 12);
      }
    }
    // Handed a transform of no size by any other caller, it draws nothing too.
    expect(drawn(light("flare"), 0, { t: { ...DEFAULT_TRANSFORM, scale: 0 } })).toEqual([]);
    expect(drawn(light("flare"), 0, { t: { ...DEFAULT_TRANSFORM, x: 0.2, scale: 0 } })).toEqual([]);
  });

  it("inside a nest it is drawn with the nest's clips, on its own layer first", () => {
    const nest = {
      id: "n1",
      type: "nest",
      start: 0,
      duration: 60,
      in: 0,
      volume: 1,
      transform: { ...DEFAULT_TRANSFORM },
      tracks: [{ id: "no", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [flare()] }],
    } as unknown as Clip;
    const { layers, asked } = frameOf(project([nest]), 10);
    expect(asked).toEqual(["nest", "light"]);
    expect(named(layers.get("nest")!.calls, "drawImage")).toEqual([["drawImage", layers.get("light")!.canvas, 0, 0]]);
  });
});
