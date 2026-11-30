import { describe, expect, it } from "vitest";
import { drawFrame, type Ctx2D } from "@/lib/render/compositor";
import { clipLook, unitProgress, unitRank, unitState } from "@/lib/render/effects";
import { effectiveTransform } from "@/lib/timeline/keyframes";
import type { Clip, TextClip } from "@/lib/timeline/types";
import { text as fixtureText } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call, type FakeGradient } from "./fake-ctx";

const doc = { width: 1000, height: 500, fps: 30 };
const tf = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "cover" as const };

// "Hello there you" at 50 px on frames 0 to 30.
function text(over: Record<string, unknown> = {}): Clip {
  return {
    id: "t", type: "text", start: 0, duration: 30, transform: tf, text: "Hello there you",
    style: { fontFamily: "Inter", fontSize: 50, fontWeight: 700, color: "#fff", align: "center" }, ...over,
  } as Clip;
}
const build = (c: Clip, frame: number) => clipLook(c, frame, doc).build!;
const REST = { dx: 0, dy: 0, scale: 1, rotation: 0, alpha: 1, blur: 0 };

describe("a piece's share of a build", () => {
  it("with no stagger every piece moves with the whole", () => {
    for (const p of [0.1, 0.5, 1]) for (const i of [0, 2, 4]) expect(unitProgress(p, i, 5, 0, "forward")).toBe(p);
  });

  it("at a stagger of 1 the pieces go one after another, each done before the next starts", () => {
    // Five pieces: each has a fifth of the time.
    expect(unitProgress(0.1, 0, 5, 1, "forward")).toBeCloseTo(0.5);
    expect(unitProgress(0.2, 0, 5, 1, "forward")).toBe(1);
    expect(unitProgress(0.2, 1, 5, 1, "forward")).toBe(0);
    expect(unitProgress(0.3, 1, 5, 1, "forward")).toBeCloseTo(0.5);
    expect(unitProgress(0.9, 4, 5, 1, "forward")).toBeCloseTo(0.5);
    expect(unitProgress(1, 4, 5, 1, "forward")).toBe(1);
  });

  it("in between, each piece takes longer and starts before the last is done, and all end with the whole", () => {
    // Five pieces at 0.5: each takes a third of the time and starts a sixth after the one before.
    expect(unitProgress(1 / 6, 0, 5, 0.5, "forward")).toBeCloseTo(0.5);
    expect(unitProgress(1 / 6, 1, 5, 0.5, "forward")).toBe(0);
    expect(unitProgress(1 / 3, 0, 5, 0.5, "forward")).toBe(1);
    expect(unitProgress(1 / 3, 1, 5, 0.5, "forward")).toBeCloseTo(0.5);
    expect(unitProgress(1, 4, 5, 0.5, "forward")).toBe(1);
    for (let i = 0; i < 5; i++) expect(unitProgress(1, i, 5, 0.5, "forward")).toBe(1);
  });

  it("never goes below 0 or above 1, and one piece alone is the whole", () => {
    for (const p of [0, 0.01, 0.37, 0.99, 1]) {
      for (let i = 0; i < 7; i++) {
        const q = unitProgress(p, i, 7, 0.8, "random");
        expect(q).toBeGreaterThanOrEqual(0);
        expect(q).toBeLessThanOrEqual(1);
      }
      expect(unitProgress(p, 0, 1, 1, "center")).toBe(p);
    }
  });

  it("goes in the order asked for", () => {
    const ranks = (count: number, order: Parameters<typeof unitRank>[2]) => Array.from({ length: count }, (_, i) => unitRank(i, count, order).rank);
    expect(ranks(5, "forward")).toEqual([0, 1, 2, 3, 4]);
    expect(ranks(5, "backward")).toEqual([4, 3, 2, 1, 0]);
    // From the middle out, and from both ends in: two pieces the same way from the middle go together.
    expect(ranks(5, "center")).toEqual([2, 1, 0, 1, 2]);
    expect(ranks(6, "center")).toEqual([2, 1, 0, 0, 1, 2]);
    expect(ranks(5, "edges")).toEqual([0, 1, 2, 1, 0]);
    expect(ranks(6, "edges")).toEqual([0, 1, 2, 2, 1, 0]);
    expect(unitRank(0, 5, "forward").ranks).toBe(5);
    expect(unitRank(0, 5, "center").ranks).toBe(3);
    expect(unitRank(0, 6, "edges").ranks).toBe(3);
  });

  it("a shuffle is every place once, the same each time, and not the reading order", () => {
    for (const count of [2, 5, 12, 40]) {
      const ranks = Array.from({ length: count }, (_, i) => unitRank(i, count, "random").rank);
      expect([...ranks].sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, i) => i));
      expect(Array.from({ length: count }, (_, i) => unitRank(i, count, "random").rank)).toEqual(ranks);
      if (count > 2) expect(ranks).not.toEqual(Array.from({ length: count }, (_, i) => i));
    }
    // Five letters and twelve do not share a start.
    expect(Array.from({ length: 5 }, (_, i) => unitRank(i, 5, "random").rank)).not.toEqual(Array.from({ length: 5 }, (_, i) => unitRank(i, 12, "random").rank));
  });
});

describe("a text's build at a frame", () => {
  it("a text with no animation, or one that moves it whole, has none", () => {
    expect(clipLook(text(), 5, doc)).toEqual({ transform: effectiveTransform(text(), 5), alpha: 1, smear: null, dip: null, reveal: null, litWord: null, litColor: null });
    expect(clipLook(text({ animationIn: { preset: "pop", frames: 10 } }), 3, doc)).not.toHaveProperty("build");
    expect(clipLook(text({ animationIn: { preset: "fade", frames: 10, by: "clip", stagger: 1 } }), 3, doc)).not.toHaveProperty("build");
  });

  it("a preset by letter leaves the whole text alone and hands each letter its share", () => {
    const c = text({ animationIn: { preset: "fade", frames: 10, by: "letter" } });
    const look = clipLook(c, 4, doc);
    expect(look.alpha).toBe(1);
    expect(look.transform).toEqual(effectiveTransform(c, 4));
    expect(look.build).toMatchObject({ by: "letter", isIn: true, p: 0.5, stagger: 0.5, order: "forward", preset: "fade" });
    // Thirteen letters: the first has faded in half way through, the last has not begun.
    expect(unitState(look.build!, 0, 13)).toBeNull();
    expect(unitState(look.build!, 12, 13)).toEqual({ ...REST, alpha: 0 });
    const mid = unitState(look.build!, 6, 13)!;
    expect(mid.alpha).toBeGreaterThan(0);
    expect(mid.alpha).toBeLessThan(1);
  });

  it("is over the moment every piece is in, and runs from the first frame of the way out", () => {
    const c = text({ animationIn: { preset: "fade", frames: 10, by: "word" }, animationOut: { preset: "fade", frames: 10, by: "word", stagger: 1 } });
    expect(clipLook(c, 8, doc).build).toBeDefined();
    expect(clipLook(c, 9, doc)).not.toHaveProperty("build");
    expect(clipLook(c, 15, doc)).not.toHaveProperty("build");
    const out = build(c, 20);
    expect(out).toMatchObject({ isIn: false, p: 0.1 });
    // One after another: the first word is leaving, the others have not started.
    expect(unitState(out, 0, 3)!.alpha).toBeCloseTo(0.7);
    expect(unitState(out, 1, 3)).toBeNull();
    expect(unitState(out, 2, 3)).toBeNull();
    const gone = build(c, 29);
    for (const i of [0, 1, 2]) expect(unitState(gone, i, 3)!.alpha).toBe(0);
  });

  it("a pop, a slide and a punch keep their own look, piece by piece", () => {
    const pop = build(text({ animationIn: { preset: "pop", frames: 10, by: "word", stagger: 0 } }), 0);
    const whole = clipLook(text({ animationIn: { preset: "pop", frames: 10 } }), 0, doc);
    expect(unitState(pop, 1, 3)).toEqual({ ...REST, scale: whole.transform.scale, alpha: whole.alpha });
    // A slide moves a piece 8% of the frame, in the text's own pixels, the way the whole text would go.
    const up = build(text({ animationOut: { preset: "slide_up", frames: 10, by: "line", stagger: 0 } }), 29);
    expect(unitState(up, 0, 2)).toEqual({ ...REST, dy: -0.08 * 500, alpha: 0 });
    const left = build(text({ animationIn: { preset: "slide_left", frames: 10, by: "letter", stagger: 0 } }), 0);
    expect(unitState(left, 0, 13)!.dx).toBeGreaterThan(0);
    expect(unitState(left, 0, 13)!.dx).toBeLessThanOrEqual(0.08 * 1000);
    const punch = build(text({ animationIn: { preset: "scale_punch", frames: 10, by: "word", stagger: 0 } }), 0);
    expect(unitState(punch, 0, 3)!.scale).toBeGreaterThan(1.25);
    expect(unitState(punch, 0, 3)!.alpha).toBe(1);
  });

  it("custom travels from its state to rest on the way in, easing out, and back to it on the way out, easing in", () => {
    const from = { x: -1, y: 2, scale: 0.5, rotation: -90, opacity: 0, blur: 20 };
    const c = text({ animationIn: { preset: "custom", frames: 10, by: "letter", stagger: 0, from }, animationOut: { preset: "custom", frames: 10, by: "letter", stagger: 0, from } });
    // The first frame is a tenth in; ease-out has come 1 − 0.9³ of the way.
    const left = 0.9 ** 3;
    const first = unitState(build(c, 0), 0, 13)!;
    expect(first.dx).toBeCloseTo(-50 * left);
    expect(first.dy).toBeCloseTo(100 * left);
    expect(first.scale).toBeCloseTo(1 - 0.5 * left);
    expect(first.rotation).toBeCloseTo(-90 * left);
    expect(first.alpha).toBeCloseTo(1 - left);
    expect(first.blur).toBeCloseTo(20 * left);
    // The last frame of the way out is the state itself.
    expect(unitState(build(c, 29), 5, 13)).toEqual({ dx: -50, dy: 100, scale: 0.5, rotation: -90, alpha: 0, blur: 20 });
    // The first frame of the way out has barely left: ease-in.
    expect(unitState(build(c, 20), 5, 13)!.alpha).toBeCloseTo(1 - 0.1 ** 3);
  });

  it("an ease re-times each piece, a preset's too", () => {
    const linear = build(text({ animationIn: { preset: "fade", frames: 10, by: "letter", stagger: 0 } }), 4);
    const eased = build(text({ animationIn: { preset: "fade", frames: 10, by: "letter", stagger: 0, ease: "ease_out" } }), 4);
    expect(unitState(linear, 0, 13)!.alpha).toBeCloseTo(0.5);
    expect(unitState(eased, 0, 13)!.alpha).toBeCloseTo(1 - 0.5 ** 3);
    const custom = build(text({ animationIn: { preset: "custom", frames: 10, by: "word", stagger: 0, ease: "linear", from: { opacity: 0 } } }), 4);
    expect(unitState(custom, 0, 3)!.alpha).toBeCloseTo(0.5);
    // A hold keeps a piece away until its time is up: words that cut in one after another.
    const held = text({ animationIn: { preset: "fade", frames: 9, by: "word", stagger: 1, ease: "hold" } });
    expect([0, 1, 2].map((i) => unitState(build(held, 1), i, 3)?.alpha ?? 1)).toEqual([0, 0, 0]);
    expect([0, 1, 2].map((i) => unitState(build(held, 2), i, 3)?.alpha ?? 1)).toEqual([1, 0, 0]);
    expect([0, 1, 2].map((i) => unitState(build(held, 5), i, 3)?.alpha ?? 1)).toEqual([1, 1, 0]);
    // And the whole text's own presets take it as well.
    const whole = text({ animationIn: { preset: "fade", frames: 10, ease: "ease_out" } });
    expect(clipLook(whole, 4, doc).alpha).toBeCloseTo(1 - 0.5 ** 3);
  });

  it("custom on the whole text fades the clip itself and moves it as one piece", () => {
    const c = text({ animationIn: { preset: "custom", frames: 10, from: { y: 1, opacity: 0, rotation: 30 } } });
    const look = clipLook(c, 0, doc);
    expect(look.alpha).toBeCloseTo(1 - 0.9 ** 3);
    expect(look.transform).toEqual(effectiveTransform(c, 0));
    expect(look.build).toMatchObject({ by: "clip", preset: "custom" });
    const whole = unitState(look.build!, 0, 1)!;
    expect(whole.alpha).toBe(1);
    expect(whole.dy).toBeCloseTo(50 * 0.9 ** 3);
    expect(whole.rotation).toBeCloseTo(30 * 0.9 ** 3);
    expect(clipLook(c, 9, doc)).not.toHaveProperty("build");
    expect(clipLook(c, 9, doc).alpha).toBe(1);
  });

  it("a state that changes nothing leaves every piece at rest", () => {
    const c = text({ animationIn: { preset: "custom", frames: 10, by: "letter", from: {} } });
    for (const i of [0, 6, 12]) expect(unitState(build(c, 3), i, 13)).toBeNull();
  });

  it("a typewriter types letter by letter whatever it is told to move", () => {
    const c = text({ animationIn: { preset: "typewriter", frames: 15, by: "word", stagger: 1 } });
    const look = clipLook(c, 4, doc);
    expect(look.reveal).toBe(5);
    expect(look).not.toHaveProperty("build");
  });

  it("more than 400 letters go word by word, and so do letters that join", () => {
    const long = text({ text: "ab ".repeat(134), animationIn: { preset: "fade", frames: 10, by: "letter" } });
    expect(build(long, 3).by).toBe("letter");
    const longer = text({ text: `${"ab ".repeat(200)}c`, animationIn: { preset: "fade", frames: 10, by: "letter" } });
    expect(build(longer, 3).by).toBe("word");
    for (const joined of ["مرحبا بكم", "नमस्ते दुनिया", "বাংলা লেখা", "தமிழ் எழுத்து"]) {
      expect(build(text({ text: joined, animationIn: { preset: "fade", frames: 10, by: "letter" } }), 3).by).toBe("word");
    }
    for (const apart of ["Hello", "Привет", "こんにちは", "한국어", "Ελληνικά"]) {
      expect(build(text({ text: apart, animationIn: { preset: "fade", frames: 10, by: "letter" } }), 3).by).toBe("letter");
    }
  });

  it("is the same at any frame rate for the same share of the time, and the same every time", () => {
    const at = (frames: number, frame: number) => build(text({ animationIn: { preset: "custom", frames, by: "letter", order: "random", from: { y: 1, opacity: 0 } } }), frame);
    // Half way through a 10-frame build and a 20-frame one.
    expect(unitState(at(10, 4), 3, 13)).toEqual(unitState(at(20, 9), 3, 13));
    expect(unitState(at(10, 4), 3, 13)).toEqual(unitState(at(10, 4), 3, 13));
  });
});

// "hi yo" at 64 px in the middle of a 1080 × 1920 frame: the fake context measures 32 px a character, so the line is
// 160 wide and starts at −80. Its letters h, i, y, o sit at −80, −48, 16 and 48.
const STYLE = { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center" };
const titled = (extra: Record<string, unknown> = {}, style: Record<string, unknown> = {}) => fixtureText("x", 0, 30, { text: "hi yo", style: { ...STYLE, ...style }, ...extra }) as TextClip;
function draw(clip: Clip, frame: number): Call[] {
  const d = docWithCaptions("short_9x16");
  d.tracks[1].clips = [clip];
  const { ctx, calls } = fakeCtx();
  drawFrame(ctx, d, frame);
  // From the clip's own drawing on: after the black frame and the clip's place.
  return calls.slice(calls.findIndex(([name]) => name === "set font"));
}
const only = (calls: Call[], ...names: string[]) => calls.filter(([name]) => names.includes(name));
// Each fillText with the font, fill and opacity it is drawn in, as a real canvas has them: a restore puts back what
// its save found (the fake context does not).
function painted(calls: Call[]): { text: unknown; x: unknown; font: unknown; fill: unknown; alpha: unknown }[] {
  let now: { font: unknown; fill: unknown; alpha: unknown } = { font: "", fill: "", alpha: 1 };
  const saved: (typeof now)[] = [];
  const out: ReturnType<typeof painted> = [];
  for (const [name, a, b] of calls) {
    if (name === "save") saved.push({ ...now });
    else if (name === "restore") now = saved.pop() ?? now;
    else if (name === "set font") now.font = a;
    else if (name === "set fillStyle") now.fill = a;
    else if (name === "set globalAlpha") now.alpha = a;
    else if (name === "fillText") out.push({ text: a, x: b, ...now });
  }
  return out;
}
// Each fillText and strokeText with what a real canvas draws it with: its opacity, its shadow's colour and its
// shadow's sideways offset, and how far right of where it stands it is thrown (away; the fake context's own place is
// never moved by setTransform, so any it is given here throws the letter off the canvas to cast only its shadow).
type Landed = { text: unknown; kind: string; alpha: number; shadow: unknown; offsetX: number; away: number };
function landed(calls: Call[]): Landed[] {
  let now = { alpha: 1, shadow: "transparent" as unknown, offsetX: 0, away: 0 };
  const saved: (typeof now)[] = [];
  const out: Landed[] = [];
  for (const [name, a, , , , e] of calls) {
    if (name === "save") saved.push({ ...now });
    else if (name === "restore") now = saved.pop() ?? now;
    else if (name === "set globalAlpha") now.alpha = a as number;
    else if (name === "set shadowColor") now.shadow = a;
    else if (name === "set shadowOffsetX") now.offsetX = a as number;
    else if (name === "setTransform") now.away = e as number;
    else if (name === "fillText" || name === "strokeText") out.push({ text: a, kind: name, ...now });
  }
  return out;
}
const HEAD: Call[] = [["set font", '700 64px "Geist", sans-serif'], ["set fillStyle", "#ffffff"], ["set textAlign", "center"], ["set textBaseline", "middle"]];

describe("drawing a text that is being built", () => {
  it("at rest, before and after its animations, it is drawn in whole lines exactly as a text with none", () => {
    const plain = draw(titled(), 15);
    expect(plain).toEqual([...HEAD, ["fillText", "hi yo", 0, 0], ["restore"]]);
    const built = titled({
      animationIn: { preset: "custom", frames: 10, by: "letter", order: "random", from: { y: 1, opacity: 0, blur: 8 } },
      animationOut: { preset: "fade", frames: 10, by: "word" },
    });
    for (const frame of [9, 10, 15, 19]) expect(draw(built, frame)).toEqual(plain);
    // And the whole of a custom animation's last frame in.
    expect(draw(titled({ animationIn: { preset: "custom", frames: 10, from: { scale: 2, rotation: 90 } } }), 9)).toEqual(plain);
  });

  it("at rest, styled words, a lit word, a typed-in way, an outline, a shadow, a glow and an underline are drawn exactly as with no build", () => {
    const build = {
      animationIn: { preset: "custom", frames: 10, by: "letter", from: { y: 1, opacity: 0 } },
      animationOut: { preset: "pop", frames: 10, by: "word", order: "edges" },
    };
    const looks: [extra: Record<string, unknown>, style: Record<string, unknown>][] = [
      [{ spans: [{ from: 0, to: 2, color: "#ff0000", fontWeight: 900, underline: true }] }, {}],
      [{ emphasis: { preset: "highlight_word", color: "#00ff00" } }, {}],
      [{}, { outlineColor: "#000000", outlineWidth: 4, shadowColor: "#000000", shadowBlur: 6, glowColor: "#00ffff", glowSize: 12 }],
      [{}, { underline: true, gradientColor: "#ff0000", letterSpacing: 0.2 }],
    ];
    for (const [extra, style] of looks) {
      for (const frame of [10, 15, 19]) expect(draw(titled({ ...extra, ...build }, style), frame)).toEqual(draw(titled(extra, style), frame));
    }
    // A typewriter's way in types as it always did beside a way out that moves letters, and so does the text after it.
    const typed = { animationIn: { preset: "typewriter", frames: 10 } };
    for (const frame of [3, 9, 15]) expect(draw(titled({ ...typed, animationOut: { preset: "fade", frames: 10, by: "letter" } }), frame)).toEqual(draw(titled(typed), frame));
  });

  it("custom on the whole text takes its crop with it, as a slide does, and letters on their own move inside it", () => {
    const crop = { left: 0.25, top: 0, right: 0, bottom: 0 };
    const whole = draw(titled({ transform: { ...tf, crop }, animationIn: { preset: "custom", frames: 10, from: { y: 1 } } }), 0).map(([name]) => name);
    // The text is moved, then cut where it now is.
    expect(whole.indexOf("translate")).toBeGreaterThan(-1);
    expect(whole.indexOf("translate")).toBeLessThan(whole.indexOf("clip"));
    // Letters moving on their own move under the cut, which stays where the text rests.
    const letters = draw(titled({ transform: { ...tf, crop }, animationIn: { preset: "custom", frames: 10, by: "letter", stagger: 0, from: { y: 1 } } }), 0).map(([name]) => name);
    expect(letters.indexOf("clip")).toBeGreaterThan(-1);
    expect(letters.indexOf("clip")).toBeLessThan(letters.indexOf("translate"));
  });

  it("letter by letter: a letter that is in is drawn as it is, one on its way at its own opacity, one not yet begun not at all", () => {
    // One after another over ten frames: on the third, h is in, i is a fifth of the way, y and o have not begun.
    const calls = draw(titled({ animationIn: { preset: "fade", frames: 10, by: "letter", stagger: 1 } }), 2);
    expect(calls.map(([name]) => name)).toEqual([
      "set font", "set fillStyle", "set textAlign", "set textBaseline",
      "set textAlign", "fillText", "save", "set globalAlpha", "fillText", "restore", "set textAlign", "restore",
    ]);
    expect(only(calls, "fillText")).toEqual([["fillText", "h", -80, 0], ["fillText", "i", -48, 0]]);
    expect(only(calls, "set textAlign").map((call) => call[1])).toEqual(["center", "left", "center"]);
    expect(only(calls, "set globalAlpha")[0][1]).toBeCloseTo(0.2);
  });

  it("each letter sits where it sits in its line, for every alignment and with room between the letters", () => {
    const at = (style: Record<string, unknown>) => only(draw(titled({ animationOut: { preset: "fade", frames: 10, by: "letter", stagger: 0 } }, style), 24), "fillText").map((call) => [call[1], call[2]]);
    expect(at({})).toEqual([["h", -80], ["i", -48], ["y", 16], ["o", 48]]);
    expect(at({ align: "left" })).toEqual([["h", -486], ["i", -454], ["y", -390], ["o", -358]]);
    expect(at({ align: "right" })).toEqual([["h", 326], ["i", 358], ["y", 422], ["o", 454]]);
    // The fake canvas adds no room, so the places are the same; the move that takes back the room after the last
    // letter is still made once, before any letter.
    const spaced = draw(titled({ animationOut: { preset: "fade", frames: 10, by: "letter", stagger: 0 } }, { letterSpacing: 0.25 }), 24);
    expect(only(spaced, "translate")).toEqual([["translate", 8, 0]]);
    expect(spaced.findIndex(([name]) => name === "translate")).toBeLessThan(spaced.findIndex(([name]) => name === "fillText"));
  });

  it("word by word: a word is one piece, and a pop scales it about its own middle", () => {
    // Half way through a pop with every word together: each word is turned about the middle of its own letters.
    const calls = draw(titled({ animationIn: { preset: "pop", frames: 10, by: "word", stagger: 0 } }), 4);
    expect(only(calls, "fillText")).toEqual([["fillText", "hi", -80, 0], ["fillText", "yo", 16, 0]]);
    // "hi" covers −80 to −16 and "yo" 16 to 80.
    expect(only(calls, "translate")).toEqual([["translate", -48, 0], ["translate", 48, -0], ["translate", 48, 0], ["translate", -48, -0]]);
    const scales = only(calls, "scale");
    expect(scales).toHaveLength(2);
    expect(scales[0]).toEqual(scales[1]);
    expect(scales[0][1]).toBe(scales[0][2]);
    expect(only(calls, "save")).toHaveLength(2);
    expect(only(calls, "restore")).toHaveLength(3);
  });

  it("line by line: a line is drawn whole, so its letters keep their shaping, and slides in the text's own pixels", () => {
    const two = titled({ text: "hi\nyo", animationOut: { preset: "slide_up", frames: 10, by: "line", stagger: 1 } });
    // Three frames into the way out: the first line is leaving, the second has not started.
    const calls = draw(two, 22);
    expect(only(calls, "fillText")).toEqual([["fillText", "hi", -32, -38.4], ["fillText", "yo", -32, 38.4]]);
    const moves = only(calls, "translate");
    expect(moves).toHaveLength(1);
    expect(moves[0][1]).toBe(0);
    expect(moves[0][2]).toBeLessThan(0);
    expect(moves[0][2]).toBeGreaterThan(-0.08 * 1920);
    // The second line is drawn after the first is put back.
    const names = calls.map(([name]) => name);
    expect(names.slice(names.indexOf("save"))).toEqual(["save", "translate", "set globalAlpha", "fillText", "restore", "fillText", "set textAlign", "restore"]);
  });

  it("custom moves, turns, scales, fades and blurs a letter about its own middle", () => {
    const from = { x: 1, y: -2, scale: 2, rotation: 90, opacity: 0.5, blur: 10 };
    // The last frame of the way out: every letter is at the state itself.
    const calls = draw(titled({ text: "hi", animationOut: { preset: "custom", frames: 10, by: "letter", from } }), 29);
    const h = calls.slice(calls.findIndex(([name]) => name === "save"), calls.findIndex(([name]) => name === "restore") + 1);
    // "h" covers −32 to 0: its middle is −16. One font size right and two up from there.
    expect(h).toEqual([
      ["save"], ["translate", -16 + 64, -128], ["rotate", Math.PI / 2], ["scale", 2, 2], ["translate", 16, -0],
      ["set globalAlpha", 0.5], ["set filter", "blur(10px)"], ["fillText", "h", -32, 0], ["restore"],
    ]);
    expect(only(calls, "fillText")).toEqual([["fillText", "h", -32, 0], ["fillText", "i", 0, 0]]);
  });

  it("a blur is the same share of the picture on a smaller canvas", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [titled({ animationOut: { preset: "custom", frames: 10, by: "word", from: { blur: 10 } } })];
    const made = fakeCtx();
    // A canvas half the project's size: the context is scaled by a half.
    const ctx = new Proxy(made.ctx as object, {
      get: (target, key) => (key === "getTransform" ? () => ({ a: 0.5, b: 0, c: 0, d: 0.5, e: 0, f: 0 }) : Reflect.get(target, key)),
      set: (target, key, value) => Reflect.set(target, key, value),
    }) as Ctx2D;
    drawFrame(ctx, d, 29);
    expect(only(made.calls, "set filter").map((call) => call[1])).toEqual(["blur(5px)", "blur(5px)"]);
  });

  it("an outlined text draws every piece's outline under every piece, each moved as its piece is", () => {
    const calls = draw(titled({ text: "hi", animationOut: { preset: "custom", frames: 10, by: "letter", stagger: 0, from: { y: 1 } } }, { outlineColor: "#000000", outlineWidth: 4 }), 29);
    expect(only(calls, "strokeText", "fillText").map((call) => call.slice(0, 2))).toEqual([["strokeText", "h"], ["strokeText", "i"], ["fillText", "h"], ["fillText", "i"]]);
    expect(only(calls, "translate")).toEqual([["translate", 0, 64], ["translate", 0, 64], ["translate", 0, 64], ["translate", 0, 64]]);
  });

  it("a glow and a shadow are laid down piece by piece too, in the same passes, each letter casting its light at its own opacity", () => {
    const calls = draw(titled({ text: "hi", animationOut: { preset: "fade", frames: 10, by: "letter", stagger: 0 } }, { glowColor: "#00ffff", glowSize: 10, shadowColor: "#000000", shadowBlur: 4, shadowX: 3 }), 24);
    // The glow's two passes (its wide one and its core), then one shadow pass, the last. In the glow's, a half-faded
    // letter only casts the glow, drawn off the canvas with its shadow brought back; in the last it is drawn as always,
    // with the shadow under it. Each at the letter's own opacity.
    const drawn = landed(calls).map((d) => [d.text, d.away > 0 ? "cast" : "fill", d.alpha, d.shadow, d.away > 0 ? d.offsetX + d.away : d.offsetX]);
    expect(drawn).toEqual([
      ["h", "cast", 0.5, "rgba(0,255,255,1)", 0], ["i", "cast", 0.5, "rgba(0,255,255,1)", 0],
      ["h", "cast", 0.5, "rgba(115,255,255,1)", 0], ["i", "cast", 0.5, "rgba(115,255,255,1)", 0],
      ["h", "fill", 0.5, "rgba(0,0,0,0.6)", 3], ["i", "fill", 0.5, "rgba(0,0,0,0.6)", 3],
    ]);
    // Thrown wholly off the canvas, which here has no width: past the left of the letters' box (32 left of the
    // middle), a font size more for ink that runs past it, and 8 pixels to spare.
    for (const d of landed(calls).filter((d) => d.away > 0)) expect(d.away).toBe(32 + 64 + 8);
  });

  it("a letter fading on its own reaches the opacity its fade has, however many passes its look takes", () => {
    const fading = { animationOut: { preset: "fade", frames: 10, by: "letter", stagger: 0 } };
    const GLOW = { glowColor: "#00ffff", glowSize: 10 };
    const OUTLINE = { outlineColor: "#000000", outlineWidth: 4 };
    const SHADOW = { shadowColor: "#000000", shadowBlur: 4 };
    const looks: Record<string, unknown>[] = [
      { ...GLOW, glowStrength: 3 },
      { ...GLOW, ...OUTLINE },
      { ...SHADOW, ...OUTLINE },
      { ...GLOW, ...SHADOW },
      { ...GLOW, glowStrength: 2.5, ...SHADOW, ...OUTLINE },
      GLOW,
      SHADOW,
      OUTLINE,
    ];
    for (const look of looks) {
      const drawn = landed(draw(titled({ text: "hi", ...fading }, look), 24));
      for (const letter of ["h", "i"]) {
        for (const kind of ["fillText", "strokeText"]) {
          // What lands on the canvas, one coat over another: half, as the fade asks, never more.
          const coats = drawn.filter((d) => d.text === letter && d.kind === kind && d.away === 0);
          if (kind === "strokeText" && !("outlineColor" in look)) expect(coats).toEqual([]);
          else expect(1 - coats.reduce((left, d) => left * (1 - d.alpha), 1)).toBeCloseTo(0.5, 9);
        }
        // Drawn off the canvas, only to cast a light.
        for (const cast of drawn.filter((d) => d.text === letter && d.away > 0)) {
          expect(cast.shadow).not.toBe("transparent");
          expect(cast.alpha).toBe(0.5);
        }
      }
    }
  });

  it("a letter below its full opacity casts the light of every pass but is filled and outlined only in the last", () => {
    const look = { glowColor: "#00ffff", glowSize: 10, glowStrength: 3, outlineColor: "#000000", outlineWidth: 4 };
    const fading = landed(draw(titled({ text: "hi", animationOut: { preset: "custom", frames: 10, by: "letter", stagger: 0, from: { opacity: 0.999 } } }, look), 29));
    const h = fading.filter((d) => d.text === "h");
    // Three wide glow passes and three cores, each its outline's light and its letter's; then the clean pass, outline
    // and letter.
    expect(h.map((d) => [d.kind, d.away > 0, d.shadow])).toEqual([
      ...Array.from({ length: 3 }, () => [["strokeText", true, "rgba(0,255,255,1)"], ["fillText", true, "rgba(0,255,255,1)"]]).flat(),
      ...Array.from({ length: 3 }, () => [["strokeText", true, "rgba(115,255,255,1)"], ["fillText", true, "rgba(115,255,255,1)"]]).flat(),
      ["strokeText", false, "transparent"], ["fillText", false, "transparent"],
    ]);
    for (const d of h) expect(d.alpha).toBe(0.999);
    // A letter at rest beside it, and the text at rest, are drawn as they always were: a coat in every pass.
    const half = landed(draw(titled({ text: "hi", animationIn: { preset: "fade", frames: 10, by: "letter", stagger: 1 } }, look), 7));
    expect(half.filter((d) => d.text === "h").map((d) => [d.kind, d.away, d.alpha])).toEqual(Array.from({ length: 7 }, () => [["strokeText", 0, 1], ["fillText", 0, 1]]).flat());
  });

  it("a look of one pass draws a fading letter in it as it always did, with nothing cast off the canvas", () => {
    const fading = { animationOut: { preset: "fade", frames: 10, by: "letter", stagger: 0 } };
    for (const look of [{ shadowColor: "#000000", shadowBlur: 4 }, { outlineColor: "#000000", outlineWidth: 4 }]) {
      const calls = draw(titled({ text: "hi", ...fading }, look), 24);
      expect(only(calls, "setTransform")).toEqual([]);
      expect(only(calls, "fillText").map((call) => call[1])).toEqual(["h", "i"]);
      expect(landed(calls).filter((d) => d.kind === "fillText").map((d) => d.alpha)).toEqual([0.5, 0.5]);
    }
    // A glow alone is two passes, its wide one and its core: the fading letter casts the wide one and is filled once,
    // with its core.
    const glowing = landed(draw(titled({ text: "hi", ...fading }, { glowColor: "#00ffff", glowSize: 10 }), 24));
    expect(glowing.map((d) => [d.text, d.away > 0, d.alpha, d.shadow])).toEqual([
      ["h", true, 0.5, "rgba(0,255,255,1)"], ["i", true, 0.5, "rgba(0,255,255,1)"],
      ["h", false, 0.5, "rgba(115,255,255,1)"], ["i", false, 0.5, "rgba(115,255,255,1)"],
    ]);
  });

  it("styled words keep their own font and colour in every piece, and a lit word its colour", () => {
    const spans = [{ from: 0, to: 2, color: "#ff0000", fontWeight: 900 }];
    const calls = draw(titled({ spans, animationOut: { preset: "fade", frames: 10, by: "letter", stagger: 0 } }), 24);
    const bold = '900 64px "Geist", sans-serif';
    const own = '700 64px "Geist", sans-serif';
    expect(painted(calls).map((p) => [p.text, p.font, p.fill, p.alpha])).toEqual([["h", bold, "#ff0000", 0.5], ["i", bold, "#ff0000", 0.5], ["y", own, "#ffffff", 0.5], ["o", own, "#ffffff", 0.5]]);
    const lit = draw(titled({ emphasis: { preset: "highlight_word", color: "#00ff00" }, animationOut: { preset: "fade", frames: 10, by: "line", stagger: 0 } }), 29);
    // The last frame: the second word is lit, and the line is see-through, so nothing of it is drawn.
    expect(only(lit, "fillText")).toEqual([]);
    const half = draw(titled({ emphasis: { preset: "highlight_word", color: "#00ff00" }, animationOut: { preset: "fade", frames: 10, by: "line", stagger: 0 } }), 24);
    expect(painted(half).map((p) => [p.text, p.x, p.fill, p.alpha])).toEqual([["hi ", -80, "#ffffff", 0.5], ["yo", 16, "#00ff00", 0.5]]);
  });

  it("an underline is drawn under each piece, on under the space to the next one, and a gradient is the one gradient for all of them", () => {
    // Half way out, the two words are each on their way, one further than the other.
    const calls = draw(titled({ animationOut: { preset: "custom", frames: 10, by: "word", from: { y: 1 } } }, { underline: true, gradientColor: "#ff0000" }), 24);
    const moves = only(calls, "translate");
    expect(moves).toHaveLength(2);
    expect(moves[0][2]).not.toBe(moves[1][2]);
    // "hi" from −80 to where "yo" starts at 16, and "yo" its own 64: together the line's 160.
    expect(only(calls, "fillRect").map((call) => [call[1], call[3]])).toEqual([[-80, 96], [16, 64]]);
    // The text's colour, then its gradient, set once before any piece.
    const fills = only(calls, "set fillStyle");
    expect(fills).toHaveLength(2);
    expect((fills[1][1] as FakeGradient).stops).toEqual([[0, "#ffffff"], [1, "#ff0000"]]);
    expect(calls.indexOf(fills[1])).toBeLessThan(calls.findIndex(([name]) => name === "save"));
  });

  it("pieces at rest side by side share one unbroken underline, as the text has at rest", () => {
    // Three words in over nine frames, one after another: on the seventh the first two are in and the third is on its way.
    const clip = titled({ text: "aa bb cc", animationIn: { preset: "fade", frames: 9, by: "word", stagger: 1 } }, { underline: true });
    const calls = draw(clip, 6);
    // "aa bb cc" is 256 wide and starts at −128: one line under "aa bb " (192), then the third word's own.
    expect(only(calls, "fillRect").map((call) => [call[1], call[3]])).toEqual([[-128, 192], [64, 64]]);
    expect(only(calls, "fillText").map((call) => call[1])).toEqual(["aa", "bb", "cc"]);
    // Letter by letter, the letters that are in share theirs too.
    const letters = draw(titled({ text: "abcd", animationIn: { preset: "fade", frames: 8, by: "letter", stagger: 1 } }, { underline: true }), 4);
    expect(only(letters, "fillRect").map((call) => [call[1], call[3]])).toEqual([[-64, 64], [0, 32]]);
    // A word in another colour ends the shared line, as it does when the text is drawn whole.
    const spans = [{ from: 3, to: 5, color: "#ff0000" }];
    const coloured = draw(titled({ text: "aa bb cc", spans, animationIn: { preset: "fade", frames: 9, by: "word", stagger: 1 } }, { underline: true }), 6);
    expect(only(coloured, "fillRect").map((call) => [call[1], call[3]])).toEqual([[-128, 96], [-32, 64], [32, 96]]);
  });

  it("pieces moved alike side by side share one underline too, so it shows no joins between them", () => {
    // Letter by letter, all together: every letter half faded, so the line is the text's one line, half faded.
    const together = draw(titled({ text: "abcd", animationOut: { preset: "fade", frames: 10, by: "letter", stagger: 0 } }, { underline: true }), 24);
    expect(only(together, "fillRect").map((call) => [call[1], call[3]])).toEqual([[-64, 128]]);
    expect(painted(together).map((p) => p.alpha)).toEqual([0.5, 0.5, 0.5, 0.5]);
    // Moved up alike, they share it too; turned or scaled, each turns about its own middle, so each keeps its own.
    const lifted = draw(titled({ text: "abcd", animationOut: { preset: "custom", frames: 10, by: "letter", stagger: 0, from: { y: -1 } } }, { underline: true }), 24);
    expect(only(lifted, "fillRect").map((call) => [call[1], call[3]])).toEqual([[-64, 128]]);
    const turned = draw(titled({ text: "abcd", animationOut: { preset: "custom", frames: 10, by: "letter", stagger: 0, from: { rotation: 30 } } }), 24);
    expect(only(turned, "fillRect")).toEqual([]);
    const turnedLined = draw(titled({ text: "abcd", animationOut: { preset: "custom", frames: 10, by: "letter", stagger: 0, from: { rotation: 30 } } }, { underline: true }), 24);
    expect(only(turnedLined, "fillRect").map((call) => [call[1], call[3]])).toEqual([[-64, 32], [-32, 32], [0, 32], [32, 32]]);
  });

  it("custom on the whole text moves all of it as one piece, box and all, and fades it as the clip", () => {
    const whole = titled({ animationIn: { preset: "custom", frames: 10, from: { y: 1, rotation: 90, opacity: 0, blur: 4 } } }, { backgroundColor: "#000000" });
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [whole];
    const { ctx, calls } = fakeCtx();
    drawFrame(ctx, d, 0);
    const left = 0.9 ** 3;
    const alpha = only(calls, "set globalAlpha")[0][1] as number;
    expect(alpha).toBeCloseTo(1 - left);
    const from = calls.findIndex(([name]) => name === "set font");
    const body = calls.slice(from);
    // The letters' box is 160 by 76.8 around the clip's middle; the turn is about that middle.
    const moves = only(body, "translate", "rotate", "set filter");
    expect(moves.map(([name]) => name)).toEqual(["translate", "rotate", "translate", "set filter"]);
    expect(moves[0][1]).toBeCloseTo(0);
    expect(moves[0][2]).toBeCloseTo(64 * left);
    expect(moves[1][1]).toBeCloseTo((Math.PI / 2) * left);
    expect((moves[3][1] as string).startsWith("blur(")).toBe(true);
    // Then the box and the line, as at rest.
    expect(body.findIndex(([name]) => name === "fill")).toBeGreaterThan(body.indexOf(moves[3]));
    expect(only(body, "fillText")).toEqual([["fillText", "hi yo", 0, 0]]);
    expect(only(body, "save")).toEqual([]);
  });

  it("a text of many letters is cut into words past 400 of them", () => {
    const long = titled({ text: `${"ab ".repeat(200)}c`, animationOut: { preset: "fade", frames: 10, by: "letter", stagger: 0 } }, { fontSize: 8 });
    const drawn = only(draw(long, 24), "fillText").map((call) => call[1]);
    expect(drawn).toHaveLength(201);
    expect(drawn[0]).toBe("ab");
  });
});
