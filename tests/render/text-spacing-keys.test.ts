import { describe, expect, it } from "vitest";
import { canvasItems } from "@/lib/editor/canvas-geometry";
import type { Sizer } from "@/lib/editor/clip-box";
import { drawFrame, type Ctx2D } from "@/lib/render/compositor";
import { fixedLines, layoutText, linesRect, textRect } from "@/lib/render/text-layout";
import type { TextClip, TimelineDoc } from "@/lib/timeline";
import { text } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call } from "./fake-ctx";

// "aa bb cc dd" at 100 px on a 1080 frame, whose lines may be 972 wide. A character is 50 wide, so the line is 550
// and fits; with half a font size of room after every character it is 1100 and breaks after "cc".
const STYLE = { fontFamily: "Geist", fontSize: 100, fontWeight: 700, color: "#ffffff", align: "center" };
const OPEN = [{ at: 0, value: 0 }, { at: 30, value: 0.5 }];
const title = (extra: Record<string, unknown> = {}, style: Record<string, unknown> = {}) =>
  text("x", 0, 60, { text: "aa bb cc dd", style: { ...STYLE, ...style }, ...extra }) as TextClip;
const keyed = (extra: Record<string, unknown> = {}, style: Record<string, unknown> = {}) => title({ keyframes: { letterSpacing: OPEN }, ...extra }, style);

// A canvas that adds the room between letters to what it measures, as a real one does: after every character.
function spacingCtx(): { ctx: Ctx2D; calls: Call[] } {
  const made = fakeCtx();
  const px = (value: unknown) => (typeof value === "string" ? parseFloat(value) : 0);
  const ctx = new Proxy(made.ctx as object, {
    get: (target, key) =>
      key === "measureText"
        ? (s: string) => ({ width: s.length * (px(/([\d.]+)px/.exec(String(Reflect.get(target, "font")))?.[1]) / 2 + px(Reflect.get(target, "letterSpacing"))) })
        : Reflect.get(target, key),
    set: (target, key, value) => Reflect.set(target, key, value),
  }) as Ctx2D;
  return { ctx, calls: made.calls };
}
function draw(clip: TextClip, frame: number): Call[] {
  const d = docWithCaptions("short_9x16");
  d.tracks[1].clips = [clip];
  const { ctx, calls } = spacingCtx();
  drawFrame(ctx, d, frame);
  return calls.slice(calls.findIndex(([name]) => name === "set font"));
}
const only = (calls: Call[], ...names: string[]) => calls.filter(([name]) => names.includes(name));
const lines = (calls: Call[]) => only(calls, "fillText").map((call) => call[1]);

describe("a text whose letter spacing is keyed", () => {
  it("a text with no such keyframes is laid out and drawn exactly as before", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [title({}, { letterSpacing: 0.1 })];
    const a = fakeCtx();
    drawFrame(a.ctx, d, 10);
    d.tracks[1].clips = [title({ keyframes: { x: [{ at: 0, value: 0.5 }], letterSpacing: [] } }, { letterSpacing: 0.1 })];
    const b = fakeCtx();
    drawFrame(b.ctx, d, 10);
    expect(b.calls).toEqual(a.calls);
    expect(only(a.calls, "set letterSpacing")).toEqual([["set letterSpacing", "10px"]]);
  });

  it("is drawn with the room it has at each frame", () => {
    const at = (frame: number) => only(draw(keyed({}, { wrap: false }), frame), "set letterSpacing").map((call) => call[1]);
    expect(at(0)).toEqual([]);
    expect(at(15)).toEqual(["25px"]);
    expect(at(30)).toEqual(["50px"]);
    expect(at(45)).toEqual(["50px"]);
  });

  it("breaks its lines once, where they break at the widest it reaches, on every frame", () => {
    expect(lines(draw(title(), 0))).toEqual(["aa bb cc dd"]);
    expect(lines(draw(title({}, { letterSpacing: 0.5 }), 0))).toEqual(["aa bb cc", "dd"]);
    for (const frame of [0, 7, 15, 30, 59]) expect(lines(draw(keyed(), frame))).toEqual(["aa bb cc", "dd"]);
    // Closing up breaks the same way: the widest is the widest, wherever it comes.
    const closing = title({ keyframes: { letterSpacing: [{ at: 0, value: 0.5 }, { at: 30, value: 0 }] } });
    for (const frame of [0, 15, 45]) expect(lines(draw(closing, frame))).toEqual(["aa bb cc", "dd"]);
  });

  it("a hand-shaped curve that overshoots its keyframes breaks the lines at the most it reaches, never wider", () => {
    // From none to a fifth of a font size, which fits on one line (770), by way of nearly half (1072 half way).
    const over = title({ keyframes: { letterSpacing: [{ at: 0, value: 0, curve: [0.3, 3, 0.7, 3] }, { at: 30, value: 0.2 }] } });
    for (const frame of [0, 15, 30, 45]) expect(lines(draw(over, frame))).toEqual(["aa bb cc", "dd"]);
    // Broken at the most the curve reaches, about 0.479 of the font size; drawn half way at 0.475.
    const set = only(draw(over, 15), "set letterSpacing").map((call) => parseFloat(call[1] as string));
    expect(set).toHaveLength(3);
    expect(set[1]).toBeCloseTo(47.88, 1);
    expect(set[2]).toBeCloseTo(47.5, 1);
    expect(set[2]).toBeLessThanOrEqual(set[1]);
    // However far a curve throws it, it is drawn at no more than twice the font size.
    const thrown = title({ keyframes: { letterSpacing: [{ at: 0, value: 0, curve: [0.2, 3, 0.8, 3] }, { at: 30, value: 2 }] } }, { wrap: false });
    expect(only(draw(thrown, 15), "set letterSpacing")).toEqual([["set letterSpacing", "200px"]]);
  });

  it("the canvas measures at the widest for the breaking, then at the room the frame has for the drawing", () => {
    expect(only(draw(keyed(), 15), "set letterSpacing").map((call) => call[1])).toEqual(["25px", "50px", "25px"]);
    // With none at this frame it is put back to none.
    expect(only(draw(keyed(), 0), "set letterSpacing").map((call) => call[1])).toEqual(["50px", "0px"]);
    const calls = draw(keyed(), 15);
    expect(calls.findIndex(([name]) => name === "fillText")).toBeGreaterThan(calls.map(([name]) => name).lastIndexOf("set letterSpacing"));
  });

  it("a centred title grows from its middle: its letters are moved back by half the room after the last, as it is now", () => {
    const shift = (frame: number) => only(draw(keyed({}, { wrap: false }), frame), "translate");
    expect(shift(0)).toEqual([]);
    expect(shift(15)).toEqual([["translate", 12.5, 0]]);
    expect(shift(30)).toEqual([["translate", 25, 0]]);
    expect(lines(draw(keyed({}, { wrap: false }), 15))).toEqual(["aa bb cc dd"]);
    expect(only(draw(keyed({}, { wrap: false }), 15), "fillText")[0].slice(2)).toEqual([0, 0]);
  });

  it("a text that is not wrapped keeps its typed lines, with no breaking to fix", () => {
    for (const frame of [0, 30]) expect(lines(draw(keyed({}, { wrap: false }), frame))).toEqual(["aa bb cc dd"]);
    expect(only(draw(keyed({}, { wrap: false }), 0), "set letterSpacing")).toEqual([]);
  });

  it("styled words break the same way, and each line is as wide as it is now", () => {
    const spans = [{ from: 0, to: 2, color: "#ff0000" }];
    const calls = draw(keyed({ spans }), 0);
    // No room at frame 0: "aa bb cc" is 400 wide and starts at −200, "dd" is 100 and starts at −50.
    expect(only(calls, "fillText").map((call) => [call[1], call[2]])).toEqual([["aa", -200], [" bb cc", -100], ["dd", -50]]);
    const wide = draw(keyed({ spans }), 30);
    expect(only(wide, "fillText").map((call) => [call[1], call[2]])).toEqual([["aa", -400], [" bb cc", -200], ["dd", -100]]);
  });

  it("its crop, its box and its gradient are worked out from the same fixed lines", () => {
    const boxed = draw(keyed({}, { backgroundColor: "#000000", backgroundPadding: 0, backgroundRadius: 0 }), 0);
    // Two lines at no room: 400 wide and two lines of 120 tall.
    expect(only(boxed, "moveTo")).toEqual([["moveTo", -200, -120]]);
    expect(only(boxed, "arcTo")[1].slice(1, 3)).toEqual([200, 120]);
  });
});

describe("laying out a text at fixed breaks", () => {
  const fifty = (spacing: number) => (s: string) => s.length * (50 + spacing * 100);
  const measures = (clip: TextClip) => ({ measure: fifty(clip.style.letterSpacing ?? 0) });

  it("breaks at the widest and measures as the clip stands", () => {
    const clip = keyed();
    const fixed = fixedLines(clip, 0.5, 1080, measures);
    expect(fixed.map((l) => l.text)).toEqual(["aa bb cc", "dd"]);
    expect(layoutText(clip, 1080, fifty(0)).map((l) => l.text)).toEqual(["aa bb cc dd"]);
    // The box of those lines at no room: the first line's 400.
    expect(linesRect(clip, fixed, fifty(0))).toMatchObject({ left: -200, right: 200, top: -120, bottom: 120 });
    expect(textRect(clip, 1080, fifty(0))).toMatchObject({ left: -275, right: 275, top: -60, bottom: 60 });
  });

  it("re-measures each styled line as the clip stands", () => {
    const clip = keyed({ spans: [{ from: 0, to: 2, fontWeight: 900 }] });
    const styled = (c: TextClip) => ({ measure: fifty(c.style.letterSpacing ?? 0), styled: (s: string) => fifty(c.style.letterSpacing ?? 0)(s) });
    const fixed = fixedLines(clip, 0.5, 1080, styled);
    expect(fixed.map((l) => [l.text, l.width])).toEqual([["aa bb cc", 400], ["dd", 100]]);
  });
});

describe("the board's box round a text whose letter spacing is keyed", () => {
  // Measured as the preview's sizer measures: with the room the clip it is handed has.
  const sizer: Sizer = {
    source: () => null,
    measure: (clip, s) => s.length * (clip.style.fontSize / 2 + (clip.style.letterSpacing ?? 0) * clip.style.fontSize),
  };
  const boxAt = (clip: TextClip, frame: number) => {
    const d: TimelineDoc = docWithCaptions("short_9x16");
    d.tracks[1].clips = [clip];
    return canvasItems(d, frame, sizer)[0].rect;
  };

  it("is as wide as the letters are at that frame, on the lines the text is drawn in", () => {
    // Two lines throughout. With no room the first is 400 wide; half way, with a quarter of a font size after each
    // letter, it is 8 × 75 less the room after the last, 575.
    expect(boxAt(keyed(), 0)).toMatchObject({ left: -200, right: 200, top: -120, bottom: 120 });
    expect(boxAt(keyed(), 15)).toMatchObject({ left: -287.5, right: 287.5, top: -120, bottom: 120 });
    expect(boxAt(keyed(), 30)).toMatchObject({ left: -375, right: 375 });
    // Unwrapped, one line that grows.
    expect(boxAt(keyed({}, { wrap: false }), 0)).toMatchObject({ left: -275, right: 275, top: -60, bottom: 60 });
    expect(boxAt(keyed({}, { wrap: false }), 30)).toMatchObject({ left: -525, right: 525 });
  });

  it("a text with no such keyframes is boxed as before", () => {
    expect(boxAt(title(), 15)).toMatchObject({ left: -275, right: 275, top: -60, bottom: 60 });
    expect(boxAt(title({}, { letterSpacing: 0.5 }), 15)).toMatchObject({ left: -375, right: 375, top: -120, bottom: 120 });
  });
});
