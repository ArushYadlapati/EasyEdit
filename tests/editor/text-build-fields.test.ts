import { describe, expect, it } from "vitest";
import {
  ANIMATION_BY,
  ANIMATION_FROM_FIELDS,
  ANIMATION_IN,
  ANIMATION_ORDER,
  ANIMATION_OUT,
  CUSTOM_ANIMATION_START,
  SHINE_FIELDS,
  animationFromShown,
  animationOps,
  movesPieces,
  overlapPercent,
  pickAnimation,
  shineOps,
  shineShown,
  shineStart,
  withAnimationBy,
  withAnimationFromShown,
  withOrder,
  withOverlapPercent,
  withShineShown,
} from "@/lib/editor/effect-fields";
import { applyOps, prepareOps, type TextAnimationIn, type TextClip } from "@/lib/timeline";
import { sampleDoc, text } from "./fixtures";

const t = (extra: Record<string, unknown> = {}) => text("x1", 0, 60, extra) as TextClip;
// Every value these builders make is one the project takes.
const takes = (patch: Record<string, unknown>) => expect(() => applyOps(sampleDoc(), prepareOps([{ op: "update_clip", clipId: "x1", patch }]))).not.toThrow();

describe("the menus of a text animation", () => {
  it("offer Custom on both sides, after the presets", () => {
    expect(ANIMATION_IN.at(-1)).toEqual({ value: "custom", label: "Custom" });
    expect(ANIMATION_OUT.at(-1)).toEqual({ value: "custom", label: "Custom" });
    expect(ANIMATION_OUT.map((a) => a.value)).toEqual(["fade", "pop", "slide_up", "slide_down", "slide_left", "slide_right", "custom"]);
  });

  it("name what moves and in what order in plain words", () => {
    expect(ANIMATION_BY).toEqual([
      { value: "clip", label: "Whole text" },
      { value: "line", label: "Line" },
      { value: "word", label: "Word" },
      { value: "letter", label: "Letter" },
    ]);
    expect(ANIMATION_ORDER.map((o) => [o.value, o.label])).toEqual([
      ["forward", "First to last"],
      ["backward", "Last to first"],
      ["center", "Middle out"],
      ["edges", "Ends in"],
      ["random", "Shuffled"],
    ]);
  });
});

describe("picking a text animation", () => {
  it("a preset picked for the first time is half a second of it and nothing else", () => {
    expect(pickAnimation(null, "pop", 30)).toEqual({ preset: "pop", frames: 15 });
  });

  it("keeps the length, what moves, the overlap, the order and the ease from one preset to the next", () => {
    const prev: TextAnimationIn = { preset: "fade", frames: 20, by: "letter", stagger: 0.3, order: "center", ease: "ease_out" };
    expect(pickAnimation(prev, "pop", 30)).toEqual({ preset: "pop", frames: 20, by: "letter", stagger: 0.3, order: "center", ease: "ease_out" });
  });

  it("Custom starts from below and see-through, and keeps a state it had", () => {
    expect(CUSTOM_ANIMATION_START).toEqual({ y: 0.5, opacity: 0 });
    expect(pickAnimation({ preset: "fade", frames: 20, by: "word" }, "custom", 30)).toEqual({ preset: "custom", frames: 20, by: "word", from: CUSTOM_ANIMATION_START });
    const custom: TextAnimationIn = { preset: "custom", frames: 9, from: { scale: 2 } };
    expect(pickAnimation(custom, "custom", 30)).toEqual(custom);
    // Another preset has no state to carry.
    expect(pickAnimation(custom, "fade", 30)).toEqual({ preset: "fade", frames: 9 });
    takes({ animationIn: pickAnimation(null, "custom", 30) });
    takes({ animationOut: pickAnimation({ preset: "custom", frames: 9, by: "letter", from: { blur: 4 } }, "pop", 30) });
  });

  it("a typewriter types letter by letter, so it carries no pieces, overlap or order", () => {
    const prev: TextAnimationIn = { preset: "fade", frames: 20, by: "word", stagger: 0.3, order: "random", ease: "ease_in" };
    expect(pickAnimation(prev, "typewriter", 30)).toEqual({ preset: "typewriter", frames: 20, ease: "ease_in" });
    expect(movesPieces({ preset: "typewriter", frames: 20 })).toBe(false);
    expect(movesPieces({ preset: "fade", frames: 20 })).toBe(true);
    expect(movesPieces(null)).toBe(false);
  });
});

describe("what a text animation moves", () => {
  const fade: TextAnimationIn = { preset: "fade", frames: 20 };

  it("the whole text keeps no overlap or order; pieces keep theirs", () => {
    expect(withAnimationBy(fade, "letter")).toEqual({ preset: "fade", frames: 20, by: "letter" });
    const built: TextAnimationIn = { preset: "fade", frames: 20, by: "letter", stagger: 0.2, order: "edges" };
    expect(withAnimationBy(built, "word")).toEqual({ ...built, by: "word" });
    expect(withAnimationBy(built, "clip")).toEqual(fade);
  });

  it("Overlap is the other end of the stagger: 100% is all together, 0% one after another", () => {
    expect(overlapPercent({ preset: "fade", frames: 20, by: "letter" })).toBe(50);
    expect(overlapPercent({ preset: "fade", frames: 20, by: "letter", stagger: 0 })).toBe(100);
    expect(overlapPercent({ preset: "fade", frames: 20, by: "letter", stagger: 1 })).toBe(0);
    expect(overlapPercent({ preset: "fade", frames: 20, by: "letter", stagger: 0.25 })).toBe(75);
    const by = { preset: "fade", frames: 20, by: "letter" } as const;
    expect(withOverlapPercent(by, 80)).toEqual({ ...by, stagger: 0.2 });
    expect(withOverlapPercent(by, 0)).toEqual({ ...by, stagger: 1 });
    expect(withOverlapPercent(by, 250)).toEqual({ ...by, stagger: 0 });
    expect(withOverlapPercent(by, -5)).toEqual({ ...by, stagger: 1 });
    expect(withOverlapPercent(by, 33.4)).toEqual({ ...by, stagger: 0.67 });
    // Half is what a build has when it says nothing, and is kept as nothing.
    expect(withOverlapPercent({ ...by, stagger: 0.2 }, 50)).toEqual(by);
  });

  it("First to last is kept as no order", () => {
    const by = { preset: "fade", frames: 20, by: "word" } as const;
    expect(withOrder(by, "random")).toEqual({ ...by, order: "random" });
    expect(withOrder({ ...by, order: "random" }, "forward")).toEqual(by);
  });
});

describe("a custom animation's state, as its fields show it", () => {
  const custom: TextAnimationIn = { preset: "custom", frames: 20, from: { x: -1, y: 0.5, scale: 0.5, rotation: -20, opacity: 0, blur: 12 } };

  it("moves show in percent of the font size, scale and opacity in percent, the turn in degrees and the blur in pixels", () => {
    expect(ANIMATION_FROM_FIELDS.map((f) => [f.key, f.label, f.suffix])).toEqual([["x", "X", "%"], ["y", "Y", "%"], ["scale", "Scale", "%"], ["rotation", "Rotation", "°"], ["opacity", "Opacity", "%"], ["blur", "Blur", "px"]]);
    expect(ANIMATION_FROM_FIELDS.map((f) => animationFromShown(custom.from!, f.key))).toEqual([-100, 50, 50, -20, 0, 12]);
    // A part left out shows as the text at rest.
    expect(ANIMATION_FROM_FIELDS.map((f) => animationFromShown({}, f.key))).toEqual([0, 0, 100, 0, 100, 0]);
  });

  it("a typed value is kept in the part's own units and range, and a part at rest is kept as nothing", () => {
    expect(withAnimationFromShown(custom, "x", 150).from).toMatchObject({ x: 1.5 });
    expect(withAnimationFromShown(custom, "x", 900).from).toMatchObject({ x: 4 });
    expect(withAnimationFromShown(custom, "y", -900).from).toMatchObject({ y: -4 });
    expect(withAnimationFromShown(custom, "scale", 250).from).toMatchObject({ scale: 2.5 });
    expect(withAnimationFromShown(custom, "scale", 900).from).toMatchObject({ scale: 4 });
    expect(withAnimationFromShown(custom, "rotation", 400).from).toMatchObject({ rotation: 360 });
    expect(withAnimationFromShown(custom, "opacity", 35).from).toMatchObject({ opacity: 0.35 });
    expect(withAnimationFromShown(custom, "blur", 250).from).toMatchObject({ blur: 100 });
    expect(withAnimationFromShown(custom, "x", 0).from).toEqual({ y: 0.5, scale: 0.5, rotation: -20, opacity: 0, blur: 12 });
    expect(withAnimationFromShown(custom, "scale", 100).from).not.toHaveProperty("scale");
    expect(withAnimationFromShown(custom, "opacity", 100).from).not.toHaveProperty("opacity");
    // The rest of the animation is untouched, and it is still one the project takes.
    expect(withAnimationFromShown({ ...custom, by: "letter", stagger: 0.2 }, "blur", 0)).toMatchObject({ preset: "custom", frames: 20, by: "letter", stagger: 0.2 });
    for (const f of ANIMATION_FROM_FIELDS) for (const typed of [f.min, f.max, 0, 100]) takes({ animationIn: withAnimationFromShown(custom, f.key, typed) });
  });
});

describe("a shine, as its fields show it", () => {
  it("turned on, it crosses once, 0.8 seconds long, as soon as the text is in", () => {
    expect(shineStart(t(), 30)).toEqual({ at: 0, frames: 24 });
    expect(shineStart(t({ animationIn: { preset: "fade", frames: 12 } }), 30)).toEqual({ at: 12, frames: 24 });
    expect(shineStart(t(), 60)).toEqual({ at: 0, frames: 48 });
    takes({ shine: shineStart(t(), 30) });
  });

  it("shows its times in seconds, its angle in degrees, and its width and strength in percent", () => {
    expect(SHINE_FIELDS.map((f) => [f.key, f.label, f.suffix])).toEqual([["at", "Starts at", "s"], ["frames", "Length", "s"], ["every", "Repeat every", "s"], ["angle", "Angle", "°"], ["width", "Width", "%"], ["strength", "Strength", "%"]]);
    const shine = { at: 15, frames: 24, every: 90, angle: -30, width: 0.4, strength: 0.6 };
    expect(SHINE_FIELDS.map((f) => shineShown(shine, f.key, 30))).toEqual([0.5, 0.8, 3, -30, 40, 60]);
    // What is left out shows as it is drawn; no repeat shows as 0.
    expect(SHINE_FIELDS.map((f) => shineShown({ at: 0, frames: 30 }, f.key, 30))).toEqual([0, 1, 0, 20, 25, 80]);
  });

  it("a typed value is kept in whole frames and in range, and what is drawn anyway is kept as nothing", () => {
    const shine = { at: 0, frames: 24 };
    expect(withShineShown(shine, "at", -0.5, 30)).toEqual({ at: -15, frames: 24 });
    expect(withShineShown(shine, "frames", 2, 30)).toEqual({ at: 0, frames: 60 });
    expect(withShineShown(shine, "frames", 0, 30)).toEqual({ at: 0, frames: 1 });
    expect(withShineShown(shine, "frames", 999, 30)).toEqual({ at: 0, frames: 600 });
    expect(withShineShown(shine, "angle", 95, 30)).toEqual({ at: 0, frames: 24, angle: 80 });
    expect(withShineShown(shine, "angle", 20, 30)).toEqual(shine);
    expect(withShineShown(shine, "width", 60, 30)).toEqual({ at: 0, frames: 24, width: 0.6 });
    expect(withShineShown(shine, "width", 0, 30)).toEqual({ at: 0, frames: 24, width: 0.02 });
    expect(withShineShown({ ...shine, width: 0.6 }, "width", 25, 30)).toEqual(shine);
    expect(withShineShown(shine, "strength", 35, 30)).toEqual({ at: 0, frames: 24, strength: 0.35 });
    expect(withShineShown({ ...shine, strength: 0.35 }, "strength", 80, 30)).toEqual(shine);
  });

  it("Repeat every 0 crosses once, and it never repeats before a crossing is over", () => {
    const shine = { at: 0, frames: 24 };
    expect(withShineShown(shine, "every", 3, 30)).toEqual({ at: 0, frames: 24, every: 90 });
    expect(withShineShown({ ...shine, every: 90 }, "every", 0, 30)).toEqual(shine);
    expect(withShineShown(shine, "every", 0.5, 30)).toEqual({ at: 0, frames: 24, every: 24 });
    // A longer crossing pushes the repeat out with it.
    expect(withShineShown({ ...shine, every: 30 }, "frames", 2, 30)).toEqual({ at: 0, frames: 60, every: 60 });
    for (const f of SHINE_FIELDS) for (const typed of [f.min, f.max, 0, 1]) takes({ shine: withShineShown({ at: 0, frames: 24, every: 30 }, f.key, typed, 30) });
  });

  it("is sent whole, and not at all when nothing changed", () => {
    expect(shineOps(t(), { at: 0, frames: 24 })).toEqual([{ op: "update_clip", clipId: "x1", patch: { shine: { at: 0, frames: 24 } } }]);
    expect(shineOps(t({ shine: { at: 0, frames: 24 } }), { frames: 24, at: 0 })).toEqual([]);
    expect(shineOps(t({ shine: { at: 0, frames: 24 } }), null)).toEqual([{ op: "update_clip", clipId: "x1", patch: { shine: null } }]);
    expect(shineOps(t(), null)).toEqual([]);
    expect(animationOps(t(), "in", pickAnimation(null, "custom", 30))).toEqual([{ op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "custom", frames: 15, from: CUSTOM_ANIMATION_START } } }]);
  });
});
