import { describe, expect, it } from "vitest";
import { drawFrame, type Ctx2D } from "@/lib/render/compositor";
import { GLOW_CORE, GLOW_CORE_WHITE, GLOW_WIDE, glowLayers } from "@/lib/render/effects";
import { alignShift, gradientBox, gradientLine, layoutText, letterSpacingOf, lettersWidth, lineHeightOf, textFont, textRect, type StyledMeasure } from "@/lib/render/text-layout";
import { DEFAULT_TRANSFORM, type Clip, type TextClip, type TimelineDoc } from "@/lib/timeline";
import { text } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";
import { fakeCtx, type Call, type FakeGradient } from "./fake-ctx";

// "hi" at 64 px in the middle of a 1080 × 1920 frame. The fake context measures half the font size a character, so
// the line is 64 wide and, at the default line height, 76.8 tall.
const STYLE = { fontFamily: "Geist", fontSize: 64, fontWeight: 700, color: "#ffffff", align: "center" };
const styled = (style: Record<string, unknown>, extra: Record<string, unknown> = {}) => text("x", 0, 30, { style: { ...STYLE, ...style }, ...extra }) as TextClip;
function draw(clip: Clip, change: (d: TimelineDoc) => void = () => {}): Call[] {
  const d = docWithCaptions("short_9x16");
  d.tracks[1].clips = [clip];
  change(d);
  const { ctx, calls } = fakeCtx();
  drawFrame(ctx, d, 10);
  // From the clip's own drawing on: after the black frame and the clip's place.
  return calls.slice(calls.findIndex(([name]) => name === "set font"));
}
const names = (calls: Call[]) => calls.map(([name]) => name);
const tenPerChar = (s: string) => s.length * 10;

describe("a text's font, spacing and line height", () => {
  it("slants the font only when the text is italic", () => {
    expect(textFont(styled({}).style, '"Geist", sans-serif')).toBe('700 64px "Geist", sans-serif');
    expect(textFont(styled({ italic: true }).style, '"Geist", sans-serif')).toBe('italic 700 64px "Geist", sans-serif');
  });
  it("spaces letters by a share of the font size", () => {
    expect(letterSpacingOf(styled({}).style)).toBeNull();
    expect(letterSpacingOf(styled({ letterSpacing: 0 }).style)).toBeNull();
    expect(letterSpacingOf(styled({ letterSpacing: 0.1 }).style)).toBe("6.4px");
    expect(letterSpacingOf(styled({ letterSpacing: -0.05 }).style)).toBe("-3.2px");
  });
  it("sets lines apart by the text's own line height", () => {
    const two = styled({ fontSize: 100, lineHeight: 2 }, { text: "A\nB" });
    expect(lineHeightOf(two.style)).toBe(2);
    expect(lineHeightOf(styled({}).style)).toBe(1.2);
    expect(layoutText(two, 1080, tenPerChar).map((l) => l.y)).toEqual([-100, 100]);
    expect(textRect(two, 1080, tenPerChar)).toMatchObject({ top: -200, bottom: 200 });
  });
});

describe("a text that is not wrapped", () => {
  // Ten letters with a space between each two, at 100 px: 19 characters, 950 wide where a character is 50.
  const spaced = (style: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => styled({ fontSize: 100, ...style }, { text: "C O M I N G S O O N", ...extra });
  const fifty = (s: string) => s.length * 50;

  it("breaks between two words once a line passes 90% of the frame, as it always did", () => {
    // A frame 800 wide has a box of 720: fourteen characters of the line fit.
    expect(layoutText(spaced(), 800, fifty).map((l) => l.text)).toEqual(["C O M I N G S", "O O N"]);
    expect(layoutText(spaced({ wrap: true }), 800, fifty)).toEqual(layoutText(spaced(), 800, fifty));
  });

  it("keeps each typed line on one line, however wide, and still breaks where a line was typed", () => {
    expect(layoutText(spaced({ wrap: false }), 800, fifty)).toEqual([{ text: "C O M I N G S O O N", x: 0, y: 0 }]);
    const two = spaced({ wrap: false }, { text: "C O M I N G S O O N\nT H I S S U M M E R" });
    expect(layoutText(two, 800, fifty).map((l) => l.text)).toEqual(["C O M I N G S O O N", "T H I S S U M M E R"]);
    expect(layoutText(two, 800, fifty).map((l) => l.y)).toEqual([-60, 60]);
  });

  it("keeps the spaces typed inside a line, which a wrapped line brings down to one, and drops those at its ends", () => {
    const gapped = (style: Record<string, unknown>) => styled({ fontSize: 20, ...style }, { text: "  C O M I N G   S O O N  \n  2 0 2 7" });
    expect(layoutText(gapped({}), 1080, tenPerChar).map((l) => l.text)).toEqual(["C O M I N G S O O N", "2 0 2 7"]);
    expect(layoutText(gapped({ wrap: false }), 1080, tenPerChar).map((l) => l.text)).toEqual(["C O M I N G   S O O N", "2 0 2 7"]);
    // With styled words the same line is kept, character for character.
    const bold = { ...gapped({ wrap: false }), spans: [{ from: 2, to: 3, fontWeight: 900 }] };
    const each: StyledMeasure = (s) => tenPerChar(s);
    const lines = layoutText(bold, 1080, tenPerChar, each);
    expect(lines.map((l) => l.text)).toEqual(["C O M I N G   S O O N", "2 0 2 7"]);
    expect(lines[0].cells!.map((c) => c.g).join("")).toBe("C O M I N G   S O O N");
    expect(lines[0].cells![0]).toMatchObject({ g: "C", at: 2, word: 0 });
    expect(lines[0].width).toBe(210);
    // An empty line stays an empty line.
    expect(layoutText(styled({ wrap: false }, { text: "A\n\nB", spans: [{ from: 0, to: 1, fontWeight: 900 }] }), 1080, tenPerChar, each).map((l) => l.text)).toEqual(["A", "", "B"]);
    expect(layoutText(styled({ wrap: false }, { text: "A\r\n \nB" }), 1080, tenPerChar).map((l) => l.text)).toEqual(["A", "", "B"]);
  });

  it("types in a line with wide gaps letter by letter, each where it sits", () => {
    const clip = styled({ wrap: false }, { text: "A   B", animationIn: { preset: "typewriter", frames: 20 } });
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [clip];
    const { ctx, calls } = fakeCtx();
    drawFrame(ctx, d, 19);
    expect(calls.filter(([name]) => name === "fillText").map((call) => call[1])).toEqual(["A   B"]);
    const early = fakeCtx();
    drawFrame(early.ctx, d, 11);
    expect(early.calls.filter(([name]) => name === "fillText").map((call) => call[1])).toEqual(["A  "]);
  });

  it("never cuts a word that is wider than the box", () => {
    const long = (style: Record<string, unknown>) => styled({ fontSize: 100, ...style }, { text: "SUPERCALIFRAGILISTIC" });
    expect(layoutText(long({}), 800, fifty).map((l) => l.text)).toEqual(["SUPERCALIFRAGI", "LISTIC"]);
    expect(layoutText(long({ wrap: false }), 800, fifty).map((l) => l.text)).toEqual(["SUPERCALIFRAGILISTIC"]);
  });

  it("stays anchored where its alignment puts it, and its box grows with the line", () => {
    expect(layoutText(spaced({ wrap: false, align: "left" }), 800, fifty)[0].x).toBe(-360);
    expect(layoutText(spaced({ wrap: false, align: "right" }), 800, fifty)[0].x).toBe(360);
    const rect = textRect(spaced({ wrap: false }), 800, fifty);
    expect([rect.left, rect.right]).toEqual([-475, 475]);
  });

  it("holds for a text with styled spans too", () => {
    const bold = spaced({}, { spans: [{ from: 0, to: 1, fontWeight: 900 }] });
    const each: StyledMeasure = (s) => fifty(s);
    expect(layoutText(bold, 800, fifty, each).map((l) => l.text)).toEqual(["C O M I N G S", "O O N"]);
    const whole = layoutText({ ...bold, style: { ...bold.style, wrap: false } }, 800, fifty, each);
    expect(whole.map((l) => l.text)).toEqual(["C O M I N G S O O N"]);
    expect(whole[0].width).toBe(950);
  });

  it("is drawn as one line", () => {
    const calls = draw(spaced({ wrap: false, fontSize: 200 }));
    expect(calls.filter(([name]) => name === "fillText")).toEqual([["fillText", "C O M I N G S O O N", 0, 0]]);
    expect(calls.filter(([name]) => name === "fillText").length).toBeLessThan(draw(spaced({ fontSize: 200 })).filter(([name]) => name === "fillText").length);
  });
});

describe("drawing a text's look", () => {
  it("plain text draws exactly as it always did", () => {
    expect(draw(styled({}))).toEqual([
      ["set font", '700 64px "Geist", sans-serif'], ["set fillStyle", "#ffffff"], ["set textAlign", "center"], ["set textBaseline", "middle"],
      ["fillText", "hi", 0, 0],
      ["restore"],
    ]);
    // A look that is switched off, as a style keeps it once it was touched, draws the same.
    expect(draw(styled({ italic: false, underline: false, letterSpacing: 0, wrap: true, gradientColor: null, gradientAngle: 30, glowColor: null, glowSize: 40, glowStrength: 2, outlineColor: null, outlineWidth: 5, shadowColor: null, backgroundColor: null }))).toEqual(draw(styled({})));
  });

  it("italic and letter spacing go into the font and the context", () => {
    const calls = draw(styled({ italic: true, letterSpacing: 0.25 }));
    expect(calls.slice(0, 2)).toEqual([["set font", 'italic 700 64px "Geist", sans-serif'], ["set letterSpacing", "16px"]]);
  });

  it("room between letters does not push a centred or right-aligned line off its anchor", () => {
    // A canvas adds the room after the last letter too: 16 px here. Centred, the letters are moved back half of it.
    const centred = draw(styled({ letterSpacing: 0.25 }));
    expect(centred.slice(0, 2)).toEqual([["set font", '700 64px "Geist", sans-serif'], ["set letterSpacing", "16px"]]);
    expect(centred).toContainEqual(["translate", 8, 0]);
    expect(draw(styled({ letterSpacing: 0.25, align: "right" }))).toContainEqual(["translate", 16, 0]);
    expect(names(draw(styled({ letterSpacing: 0.25, align: "left" })))).not.toContain("translate");
    expect(names(draw(styled({})))).not.toContain("translate");
    // The box around the text is as wide as its letters: the fake context measures "hi" 64 wide whatever the spacing,
    // of which 16 is the room after the "i".
    const spaced = styled({ letterSpacing: 0.25 });
    expect(alignShift(spaced.style)).toBe(8);
    expect(lettersWidth(spaced.style, "hi", 64)).toBe(48);
    expect(lettersWidth(spaced.style, "", 0)).toBe(0);
    const rect = textRect(spaced, 1080, () => 64);
    expect([rect.left, rect.right]).toEqual([-24, 24]);
  });

  it("an underline runs under each line, as wide as the line", () => {
    const calls = draw(styled({ underline: true }));
    const line = calls.find(([name]) => name === "fillRect")!;
    expect(line.slice(1, 4)).toEqual([-32, 64 * 0.42, 64]);
    expect(line[4]).toBeCloseTo(64 / 14);
    expect(names(calls).indexOf("fillRect")).toBeLessThan(names(calls).indexOf("fillText"));
    // Left-aligned text starts at the left of its box.
    expect(draw(styled({ underline: true, align: "left" })).find(([name]) => name === "fillRect")![1]).toBe(-486);
  });

  it("an outline is drawn under the letters, twice its width so its outer half shows", () => {
    const calls = draw(styled({ outlineColor: "#000000", outlineWidth: 6 }));
    expect(calls.slice(4)).toEqual([
      ["set lineJoin", "round"], ["set lineWidth", 12], ["set strokeStyle", "#000000"],
      ["strokeText", "hi", 0, 0],
      ["fillText", "hi", 0, 0],
      ["restore"],
    ]);
    // No width is no outline.
    expect(names(draw(styled({ outlineColor: "#000000", outlineWidth: 0 })))).not.toContain("strokeText");
  });

  it("a shadow falls from the letters, once", () => {
    const calls = draw(styled({ shadowColor: "#102030", shadowBlur: 10, shadowX: 4, shadowY: 8, shadowOpacity: 0.5 }));
    expect(calls.slice(4)).toEqual([
      ["set shadowColor", "rgba(16,32,48,0.5)"], ["set shadowBlur", 10], ["set shadowOffsetX", 4], ["set shadowOffsetY", 8],
      ["fillText", "hi", 0, 0],
      ["set shadowColor", "transparent"],
      ["restore"],
    ]);
    expect(names(draw(styled({ shadowColor: "#102030", shadowOpacity: 0 })))).not.toContain("set shadowColor");
  });

  it("with an outline, the shadow falls from both and the letters are drawn clean on top", () => {
    const calls = draw(styled({ outlineColor: "#000000", outlineWidth: 6, shadowColor: "#000000", shadowBlur: 10, shadowY: 8 }));
    expect(names(calls.slice(4))).toEqual([
      "set lineJoin", "set lineWidth", "set strokeStyle",
      "set shadowColor", "set shadowBlur", "set shadowOffsetX", "set shadowOffsetY",
      "strokeText", "fillText", "set shadowColor", "strokeText", "fillText", "restore",
    ]);
  });

  it("a background is one rounded box behind all the lines, at its own opacity", () => {
    const calls = draw(styled({ backgroundColor: "#ff0000", backgroundOpacity: 0.5, backgroundPadding: 0.5, backgroundRadius: 0.25 }), (d) => {
      d.tracks[1].clips[0].transform = { ...DEFAULT_TRANSFORM, opacity: 0.8 };
    });
    // The line is 64 × 76.8 and the padding 32 on every side, so the box is 128 × 140.8 around the centre.
    expect(calls.slice(4, 8)).toEqual([["set globalAlpha", 0.4], ["set fillStyle", "#ff0000"], ["beginPath"], ["moveTo", -64 + 16, -70.4]]);
    expect(calls.filter(([name]) => name === "arcTo").map((call) => call[5])).toEqual([16, 16, 16, 16]);
    const after = calls.slice(names(calls).indexOf("fill"));
    expect(after).toEqual([["fill"], ["set globalAlpha", 0.8], ["set fillStyle", "#ffffff"], ["fillText", "hi", 0, 0], ["restore"]]);
  });

  it("a box's rounding never passes half its short side", () => {
    const calls = draw(styled({ backgroundColor: "#ff0000", backgroundPadding: 0, backgroundRadius: 2 }));
    expect(calls.filter(([name]) => name === "arcTo").map((call) => call[5])).toEqual([32, 32, 32, 32]);
  });

  it("a typed-in text outlines and fills only the letters shown so far", () => {
    const clip = styled({ outlineColor: "#000000", outlineWidth: 4 }, { text: "hello", animationIn: { preset: "typewriter", frames: 20 } });
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [clip];
    const { ctx, calls } = fakeCtx();
    drawFrame(ctx, d, 9); // half way through the typing
    const stroked = calls.filter(([name]) => name === "strokeText");
    const filled = calls.filter(([name]) => name === "fillText");
    expect(stroked).toHaveLength(1);
    expect(filled).toHaveLength(1);
    expect(stroked[0][1]).toBe(filled[0][1]);
    expect(String(filled[0][1]).length).toBeLessThan(5);
    expect(names(calls).indexOf("strokeText")).toBeLessThan(names(calls).indexOf("fillText"));
  });
});

// A gradient as the fake context hands it out, with the stops it was given.
const gradientOf = (...stops: [number, string][]) => ({ stops, addColorStop: expect.any(Function) });
const fills = (calls: Call[]) => calls.filter(([name]) => name === "set fillStyle").map((call) => call[1]);

describe("the line a text's gradient runs along", () => {
  const box = { left: -100, top: -20, right: 100, bottom: 20 };
  it("goes from left to right at 0 and from top to bottom at 90, through the box's middle", () => {
    expect(gradientLine(box, 0)).toEqual({ x0: -100, y0: 0, x1: 100, y1: 0 });
    expect(gradientLine(box, 90)).toEqual({ x0: 0, y0: -20, x1: 0, y1: 20 });
    expect(gradientLine(box, -90)).toEqual({ x0: 0, y0: 20, x1: 0, y1: -20 });
    expect(gradientLine(box, 180)).toEqual({ x0: 100, y0: 0, x1: -100, y1: 0 });
    expect(gradientLine({ left: 10, top: 0, right: 30, bottom: 40 }, 90)).toEqual({ x0: 20, y0: 0, x1: 20, y1: 40 });
  });
  it("on a slant, is long enough that the box's far corners take the two end colours", () => {
    const line = gradientLine({ left: -50, top: -50, right: 50, bottom: 50 }, 45);
    expect([line.x0, line.y0, line.x1, line.y1]).toEqual([-50, -50, 50, 50]);
    // A wide box at 45 degrees: the corner (100, 20) projects onto the end of the line.
    const wide = gradientLine(box, 45);
    const along = (x: number, y: number) => ((x - wide.x0) * (wide.x1 - wide.x0) + (y - wide.y0) * (wide.y1 - wide.y0)) / ((wide.x1 - wide.x0) ** 2 + (wide.y1 - wide.y0) ** 2);
    expect(along(100, 20)).toBeCloseTo(1);
    expect(along(-100, -20)).toBeCloseTo(0);
    expect(along(0, 0)).toBeCloseTo(0.5);
  });
  it("crosses the letters, not the room between lines", () => {
    // Two lines at 100 px set two font sizes apart: the letters run from 150 above the middle to 150 below it.
    const two = styled({ fontSize: 100, lineHeight: 2 }, { text: "A\nB" });
    const lines = layoutText(two, 1080, tenPerChar);
    const rect = textRect(two, 1080, tenPerChar);
    expect(rect).toMatchObject({ top: -200, bottom: 200 });
    expect(gradientBox(two, lines, rect)).toEqual({ left: -5, right: 5, top: -150, bottom: 150 });
    // One line is a font size tall, however far apart its lines would be.
    const one = styled({ fontSize: 100, lineHeight: 4 });
    expect(gradientBox(one, layoutText(one, 1080, tenPerChar), textRect(one, 1080, tenPerChar))).toMatchObject({ top: -50, bottom: 50 });
  });
  it("runs from the top of the first line's letters to the feet of the last line's, where the canvas can tell", () => {
    // Capitals that reach 36 above a line's middle and 30 below it, and small letters 20 and 30.
    const reach = (s: string) => (s === s.toUpperCase() ? { up: 36, down: 30 } : { up: 20, down: 30 });
    const two = styled({ fontSize: 100 }, { text: "TOP\nfoot" });
    const lines = layoutText(two, 1080, tenPerChar);
    expect(lines.map((l) => l.y)).toEqual([-60, 60]);
    expect(gradientBox(two, lines, textRect(two, 1080, tenPerChar), reach)).toMatchObject({ top: -96, bottom: 90 });
    // Empty lines at either end have no letters: the nearest line with some gives the edge.
    const padded = styled({ fontSize: 100 }, { text: "\nTOP\n \n" });
    const four = layoutText(padded, 1080, tenPerChar);
    expect(four.map((l) => l.y)).toEqual([-180, -60, 60, 180]);
    expect(gradientBox(padded, four, textRect(padded, 1080, tenPerChar), reach)).toMatchObject({ top: -96, bottom: -30 });
  });
  it("is a font size to a line where the canvas cannot tell, or the letters have no height", () => {
    const one = styled({ fontSize: 100 });
    const lines = layoutText(one, 1080, tenPerChar);
    const rect = textRect(one, 1080, tenPerChar);
    expect(gradientBox(one, lines, rect, () => null)).toMatchObject({ top: -50, bottom: 50 });
    expect(gradientBox(one, lines, rect, () => ({ up: 0, down: 0 }))).toMatchObject({ top: -50, bottom: 50 });
    const blank = styled({ fontSize: 100 }, { text: " " });
    expect(gradientBox(blank, layoutText(blank, 1080, tenPerChar), textRect(blank, 1080, tenPerChar), () => ({ up: 36, down: 30 }))).toMatchObject({ top: -50, bottom: 50 });
  });
});

describe("a text filled with a gradient", () => {
  it("is one gradient from its colour to the second, from the top of the letters to their feet", () => {
    expect(draw(styled({ gradientColor: "#ff0000" }))).toEqual([
      ["set font", '700 64px "Geist", sans-serif'], ["set fillStyle", "#ffffff"], ["set textAlign", "center"], ["set textBaseline", "middle"],
      ["createLinearGradient", 0, -32, 0, 32], ["set fillStyle", gradientOf([0, "#ffffff"], [1, "#ff0000"])],
      ["fillText", "hi", 0, 0],
      ["restore"],
    ]);
  });

  it("is as tall as the letters a real canvas measures, so the top of a capital is the first colour and its foot the second", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [styled({ gradientColor: "#ff0000" })];
    const { ctx, calls } = fakeCtx();
    // A canvas that knows how far letters reach above and below the line's middle, as a browser's does.
    const measuring = new Proxy(ctx as object, {
      get: (target, key) => (key === "measureText" ? (s: string) => ({ width: s.length * 32, actualBoundingBoxAscent: 24, actualBoundingBoxDescent: 20 }) : Reflect.get(target, key)),
      set: (target, key, value) => Reflect.set(target, key, value),
    }) as Ctx2D;
    drawFrame(measuring, d, 10);
    expect(calls).toContainEqual(["createLinearGradient", 0, -24, 0, 20]);
  });

  it("travels the way its angle says, across the letters' own box", () => {
    expect(draw(styled({ gradientColor: "#ff0000", gradientAngle: 0 }))).toContainEqual(["createLinearGradient", -32, 0, 32, 0]);
    expect(draw(styled({ gradientColor: "#ff0000", gradientAngle: 180 }))).toContainEqual(["createLinearGradient", 32, 0, -32, 0]);
    // Left-aligned, the letters start at the left of the text's box.
    expect(draw(styled({ gradientColor: "#ff0000", gradientAngle: 0, align: "left" }))).toContainEqual(["createLinearGradient", -486, 0, -422, 0]);
  });

  it("stays on the letters when room between them moves the line", () => {
    // The letters are 48 wide and are moved 8 to the right, and the gradient is given in the moved space.
    const calls = draw(styled({ gradientColor: "#ff0000", gradientAngle: 0, letterSpacing: 0.25 }));
    expect(calls).toContainEqual(["createLinearGradient", -32, 0, 16, 0]);
    expect(names(calls).indexOf("createLinearGradient")).toBeLessThan(names(calls).indexOf("translate"));
  });

  it("fills the underline too", () => {
    const calls = draw(styled({ gradientColor: "#ff0000", underline: true }));
    expect(fills(calls)).toEqual(["#ffffff", gradientOf([0, "#ffffff"], [1, "#ff0000"])]);
    expect(names(calls).slice(-3)).toEqual(["fillRect", "fillText", "restore"]);
  });

  it("is under an outline's letters and over a background, which keeps its own colour", () => {
    const outlined = draw(styled({ gradientColor: "#ff0000", outlineColor: "#000000", outlineWidth: 6 }));
    expect(names(outlined).slice(-3)).toEqual(["strokeText", "fillText", "restore"]);
    expect(fills(outlined).at(-1)).toEqual(gradientOf([0, "#ffffff"], [1, "#ff0000"]));
    const boxed = draw(styled({ gradientColor: "#ff0000", backgroundColor: "#0000ff" }));
    expect(fills(boxed)).toEqual(["#ffffff", "#0000ff", gradientOf([0, "#ffffff"], [1, "#ff0000"])]);
    expect(names(boxed).indexOf("fill")).toBeLessThan(names(boxed).lastIndexOf("set fillStyle"));
  });

  it("leaves a span with a colour of its own in that colour", () => {
    const clip = styled({ gradientColor: "#ff0000" }, { text: "red hot", spans: [{ from: 0, to: 3, color: "#00ff00" }] });
    const calls = draw(clip);
    const gradient = gradientOf([0, "#ffffff"], [1, "#ff0000"]);
    // The span in its own green, the rest in the gradient, and the gradient left set for whatever is drawn next.
    expect(fills(calls)).toEqual(["#ffffff", gradient, "#00ff00", gradient, gradient]);
    const written = calls.filter(([name]) => name === "fillText").map((call) => call[1]);
    expect(written).toEqual(["red", " hot"]);
  });

  it("fills a text that is typed in, letter by letter, and never falls back to the one colour", () => {
    const clip = styled({ gradientColor: "#ff0000" }, { text: "hello", animationIn: { preset: "typewriter", frames: 20 } });
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [clip];
    const { ctx, calls } = fakeCtx();
    drawFrame(ctx, d, 9);
    const own = calls.slice(calls.findIndex(([name]) => name === "createLinearGradient"));
    // The gradient is across the whole text's box, though only some of it shows yet.
    expect(own[0]).toEqual(["createLinearGradient", 0, -32, 0, 32]);
    expect(fills(own).every((fill) => typeof fill !== "string")).toBe(true);
    expect(own.filter(([name]) => name === "fillText")).toHaveLength(1);
  });

  it("a lit word keeps its own colour over the gradient", () => {
    const clip = styled({ gradientColor: "#ff0000" }, { text: "go now", emphasis: { preset: "highlight_word", color: "#ffff00" } });
    const calls = draw(clip);
    const own = fills(calls.slice(names(calls).indexOf("createLinearGradient")));
    expect(own.filter((fill) => typeof fill === "string")).toEqual(["#ffff00"]);
    expect((own[0] as FakeGradient).stops).toEqual([[0, "#ffffff"], [1, "#ff0000"]]);
  });

  it("a colour the canvas cannot read leaves the text in its one colour", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [styled({ color: "no such colour", gradientColor: "#ff0000" })];
    const { ctx, calls } = fakeCtx();
    const picky = new Proxy(ctx as object, {
      get: (target, key) =>
        key === "createLinearGradient"
          ? () => ({
              addColorStop() {
                throw new SyntaxError("not a colour");
              },
            })
          : Reflect.get(target, key),
      set: (target, key, value) => Reflect.set(target, key, value),
    }) as typeof ctx;
    expect(() => drawFrame(picky, d, 10)).not.toThrow();
    expect(fills(calls).every((fill) => typeof fill === "string")).toBe(true);
    expect(calls.filter(([name]) => name === "fillText")).toHaveLength(1);
  });
});

describe("a glow around a text", () => {
  const GLOW = { glowColor: "#00ffff", glowSize: 20 };

  // Cyan's core, nearer white: 0 + 255 × 0.45 is 115.
  const WIDE = "rgba(0,255,255,1)";
  const CORE = "rgba(115,255,255,1)";

  it("is light: a wide soft pass that runs on from letter to letter, and a tight core nearer white along their edges", () => {
    expect([GLOW_WIDE, GLOW_CORE, GLOW_CORE_WHITE]).toEqual([1.5, 0.35, 0.45]);
    expect(glowLayers("#00ffff", 20, [1])).toEqual([{ blur: 20 * GLOW_WIDE, color: WIDE }, { blur: 20 * GLOW_CORE, color: CORE }]);
    // Every wide pass goes down before any core, so the cores lie on top; a share of a pass is that much fainter.
    expect(glowLayers("#ff5a00", 30, [1, 0.5])).toEqual([
      { blur: 45, color: "rgba(255,90,0,1)" }, { blur: 45, color: "rgba(255,90,0,0.5)" },
      { blur: 30 * GLOW_CORE, color: "rgba(255,164,115,1)" }, { blur: 30 * GLOW_CORE, color: "rgba(255,164,115,0.5)" },
    ]);
    expect(glowLayers("#ffffff", 10, [])).toEqual([]);
  });

  it("is the letters' own soft shadow, straight under them, and the letters drawn with its core are the letters", () => {
    expect(draw(styled(GLOW)).slice(4)).toEqual([
      ["set shadowOffsetX", 0], ["set shadowOffsetY", 0],
      ["set shadowBlur", 20 * GLOW_WIDE], ["set shadowColor", WIDE],
      ["fillText", "hi", 0, 0],
      ["set shadowBlur", 20 * GLOW_CORE], ["set shadowColor", CORE],
      ["fillText", "hi", 0, 0],
      ["set shadowColor", "transparent"],
      ["restore"],
    ]);
  });

  it("is laid down once for each whole part of its strength, and once more at what is left over, the wide passes and then the cores", () => {
    const passes = (glowStrength: number) => draw(styled({ ...GLOW, glowStrength })).filter(([name, value]) => name === "set shadowColor" && value !== "transparent").map((call) => call[1]);
    expect(passes(1)).toEqual([WIDE, CORE]);
    expect(passes(3)).toEqual([WIDE, WIDE, WIDE, CORE, CORE, CORE]);
    expect(passes(2.5)).toEqual([WIDE, WIDE, "rgba(0,255,255,0.5)", CORE, CORE, "rgba(115,255,255,0.5)"]);
    expect(passes(0.4)).toEqual(["rgba(0,255,255,0.4)", "rgba(115,255,255,0.4)"]);
    expect(draw(styled({ ...GLOW, glowStrength: 2.5 })).filter(([name]) => name === "fillText")).toHaveLength(6);
  });

  it("with no size, no strength or no colour is no glow at all", () => {
    const plain = draw(styled({}));
    expect(draw(styled({ glowColor: "#00ffff" }))).toEqual(plain);
    expect(draw(styled({ ...GLOW, glowSize: 0 }))).toEqual(plain);
    expect(draw(styled({ ...GLOW, glowStrength: 0 }))).toEqual(plain);
    expect(draw(styled({ ...GLOW, glowColor: null }))).toEqual(plain);
    // A strength too small for one pass is no glow, and the letters are still drawn.
    expect(draw(styled({ ...GLOW, glowStrength: 0.0004 }))).toEqual(plain);
    expect(draw(styled({ ...GLOW, glowStrength: 0.0004 }, { transform: { ...DEFAULT_TRANSFORM, opacity: 0.5 } })).filter(([name]) => name === "fillText")).toHaveLength(1);
  });

  it("is the same share of the picture on a canvas of any size", () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[1].clips = [styled(GLOW)];
    const { ctx, calls } = fakeCtx();
    // A canvas half the project's size, as a small preview is.
    const half = new Proxy(ctx as object, {
      get: (target, key) => (key === "getTransform" ? () => ({ a: 0.5, b: 0, c: 0, d: 0.5, e: 0, f: 0 }) : Reflect.get(target, key)),
      set: (target, key, value) => Reflect.set(target, key, value),
    }) as Ctx2D;
    drawFrame(half, d, 10);
    expect(calls).toContainEqual(["set shadowBlur", 20 * GLOW_WIDE * 0.5]);
    expect(calls).toContainEqual(["set shadowBlur", 20 * GLOW_CORE * 0.5]);
  });

  it("falls from an outline too, and the outline and letters are then drawn clean on top", () => {
    const calls = draw(styled({ ...GLOW, outlineColor: "#000000", outlineWidth: 6 }));
    expect(names(calls.slice(4))).toEqual([
      "set lineJoin", "set lineWidth", "set strokeStyle",
      "set shadowOffsetX", "set shadowOffsetY",
      "set shadowBlur", "set shadowColor", "strokeText", "fillText",
      "set shadowBlur", "set shadowColor", "strokeText", "fillText",
      "set shadowColor", "strokeText", "fillText", "restore",
    ]);
  });

  it("lies under the drop shadow, which lies under the letters", () => {
    const calls = draw(styled({ ...GLOW, shadowColor: "#102030", shadowBlur: 10, shadowX: 4, shadowY: 8, shadowOpacity: 0.5 }));
    expect(calls.slice(4)).toEqual([
      ["set shadowOffsetX", 0], ["set shadowOffsetY", 0],
      ["set shadowBlur", 20 * GLOW_WIDE], ["set shadowColor", WIDE],
      ["fillText", "hi", 0, 0],
      ["set shadowBlur", 20 * GLOW_CORE], ["set shadowColor", CORE],
      ["fillText", "hi", 0, 0],
      ["set shadowColor", "transparent"],
      ["set shadowColor", "rgba(16,32,48,0.5)"], ["set shadowBlur", 10], ["set shadowOffsetX", 4], ["set shadowOffsetY", 8],
      ["fillText", "hi", 0, 0],
      ["set shadowColor", "transparent"],
      ["restore"],
    ]);
  });

  it("glows around a gradient's letters and their underline, and over a background", () => {
    const calls = draw(styled({ ...GLOW, gradientColor: "#ff0000", underline: true, backgroundColor: "#0000ff" }));
    const from = names(calls).indexOf("set shadowColor");
    expect(names(calls).indexOf("fill")).toBeLessThan(from);
    expect(names(calls.slice(from))).toEqual(["set shadowColor", "fillRect", "fillText", "set shadowBlur", "set shadowColor", "fillRect", "fillText", "set shadowColor", "restore"]);
    expect(fills(calls).at(-1)).toEqual(gradientOf([0, "#ffffff"], [1, "#ff0000"]));
  });

  it("is not cut off by a crop on another side", () => {
    const cropped = (style: Record<string, unknown>) =>
      draw(styled(style, { transform: { ...DEFAULT_TRANSFORM, crop: { left: 0.5, top: 0, right: 0, bottom: 0 } } })).find(([name]) => name === "rect")!.slice(1) as number[];
    const [left, top, width, height] = cropped({});
    // The cut side stays where it is; each uncut side moves out by as far as the glow's wide pass reaches.
    expect(cropped(GLOW)).toEqual([left, top - 30, width + 30, height + 60]);
    expect(cropped({ ...GLOW, glowStrength: 0 })).toEqual([left, top, width, height]);
  });
});
