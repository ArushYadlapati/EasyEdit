// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import type { TextClip } from "@/lib/timeline";
import { text } from "../editor/fixtures";
import { renderHook } from "../helpers/dom";

const hi = text("t", 0, 30) as TextClip; // "hi", 700 weight, 64 px Geist

// Each test takes a fresh copy of the module, so its one shared context is made anew.
async function freshMeasure() {
  vi.resetModules();
  const { useTextMeasure } = await import("@/components/editor/text-measure");
  return { useTextMeasure, measure: renderHook(() => useTextMeasure()).result.current };
}

afterEach(() => vi.restoreAllMocks());

it("measures in the clip's font on one shared context, made on the first measure", async () => {
  const fonts: string[] = [];
  const fake = {
    set font(value: string) {
      fonts.push(value);
    },
    measureText: (s: string) => ({ width: s.length * 10 }),
  };
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => fake) as never);
  const { useTextMeasure, measure } = await freshMeasure();
  expect(getContext).not.toHaveBeenCalled();
  expect(measure(hi, "hello")).toBe(50);
  expect(measure({ ...hi, style: { ...hi.style, fontFamily: "Lobster", fontWeight: 400, fontSize: 30 } }, "a")).toBe(10);
  expect(fonts).toEqual(['700 64px "Geist", sans-serif', '400 30px "Lobster", sans-serif']);
  expect(getContext).toHaveBeenCalledTimes(1);
  // The same function on every render.
  const { result, rerender } = renderHook(() => useTextMeasure());
  const first = result.current;
  rerender();
  expect(result.current).toBe(first);
  expect(first).toBe(measure);
});

it("without a 2D context, each character is half the font size wide", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => null) as never);
  const { measure } = await freshMeasure();
  expect(measure(hi, "hello")).toBe(160);
});

it("measures as the preview draws: slanted when the text is, and with the room between its letters", async () => {
  const set: [string, string][] = [];
  const fake = {
    set font(value: string) {
      set.push(["font", value]);
    },
    set letterSpacing(value: string) {
      set.push(["letterSpacing", value]);
    },
    measureText: (s: string) => ({ width: s.length * 10 }),
  };
  const { measureLine } = await import("@/components/editor/text-measure");
  const spaced: TextClip = { ...hi, style: { ...hi.style, italic: true, letterSpacing: 0.25 } };
  expect(measureLine(fake, spaced, '"Geist", sans-serif', "hello")).toBe(50);
  expect(set).toEqual([["font", 'italic 700 64px "Geist", sans-serif'], ["letterSpacing", "16px"]]);
  // A styled span is measured in its own weight and slant, with the text's spacing; a text with none says so, since
  // the context is kept between measures.
  set.length = 0;
  measureLine(fake, spaced, '"Geist", sans-serif', "h", { from: 0, to: 1, fontWeight: 900, italic: false });
  measureLine(fake, hi, '"Geist", sans-serif', "h");
  expect(set).toEqual([["font", '900 64px "Geist", sans-serif'], ["letterSpacing", "16px"], ["font", '700 64px "Geist", sans-serif'], ["letterSpacing", "0px"]]);
});
