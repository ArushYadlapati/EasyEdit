import { describe, expect, it } from "vitest";
import {
  ANIMATION_IN,
  ANIMATION_OUT,
  CUSTOM_CURVE,
  CUSTOM_START,
  EASES,
  EMPHASIS,
  FROM_FIELDS,
  START_CURVE,
  TRANSITION_KINDS,
  animationOps,
  emphasisOps,
  emphasisOptions,
  emphasisPercent,
  fromShown,
  pickEmphasis,
  pickTransition,
  softnessPercent,
  transitionEase,
  transitionKinds,
  transitionOps,
  withEmphasisPercent,
  withFrom,
  withSoftness,
  withTransitionEase,
} from "@/lib/editor/effect-fields";
import { Transition, TransitionKind, type MediaClip, type TextClip } from "@/lib/timeline";
import { text, video } from "./fixtures";

const v = video("c1", 0, 60) as MediaClip;
const t = text("x1", 0, 60) as TextClip;

describe("effect option lists", () => {
  it("offers Crossfade only for In", () => {
    expect(TRANSITION_KINDS.find((k) => k.value === "crossfade")).toMatchObject({ in: true, out: false });
    expect(TRANSITION_KINDS.filter((k) => k.out).map((k) => k.value)).not.toContain("crossfade");
  });
  it("keeps typewriter and scale punch out of Out", () => {
    expect(ANIMATION_IN.map((a) => a.value)).toContain("typewriter");
    expect(ANIMATION_OUT.map((a) => a.value)).not.toContain("typewriter");
    expect(ANIMATION_OUT.map((a) => a.value)).not.toContain("scale_punch");
  });
  it("offers shake and pulse for emphasis, and highlight word only to a clip that has it", () => {
    expect(EMPHASIS.map((e) => e.value)).toEqual(["shake", "pulse"]);
    expect(emphasisOptions(undefined)).toEqual(EMPHASIS);
    expect(emphasisOptions("pulse")).toEqual(EMPHASIS);
    expect(emphasisOptions("highlight_word")).toEqual([...EMPHASIS, { value: "highlight_word", label: "Highlight word" }]);
  });
});

describe("op builders", () => {
  it("sends the whole transition in one update_clip", () => {
    expect(transitionOps(v, "in", { kind: "fade", frames: 15 })).toEqual([
      { op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "fade", frames: 15 } } },
    ]);
  });
  it("sends null for None and nothing when unchanged", () => {
    const withOut = video("c1", 0, 60, { transitionOut: { kind: "zoom", frames: 9 } }) as MediaClip;
    expect(transitionOps(withOut, "out", null)).toEqual([{ op: "update_clip", clipId: "c1", patch: { transitionOut: null } }]);
    expect(transitionOps(withOut, "out", { frames: 9, kind: "zoom" })).toEqual([]);
    expect(transitionOps(v, "in", null)).toEqual([]);
  });
  it("builds animation and emphasis ops", () => {
    expect(animationOps(t, "in", { preset: "pop", frames: 12 })).toEqual([
      { op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "pop", frames: 12 } } },
    ]);
    expect(emphasisOps(t, { preset: "shake" })).toEqual([{ op: "update_clip", clipId: "x1", patch: { emphasis: { preset: "shake" } } }]);
    expect(emphasisOps(t, null)).toEqual([]);
  });
});

describe("a wipe's softness as its field shows it", () => {
  it("is a whole percent, 15 when it has none of its own", () => {
    expect(softnessPercent({ kind: "wipe", frames: 9 })).toBe(15);
    expect(softnessPercent({ kind: "iris", frames: 9, softness: 0 })).toBe(0);
    expect(softnessPercent({ kind: "wipe", frames: 9, softness: 0.333 })).toBe(33);
  });
  it("is set from what was typed, kept between 0 and 100, and left out again at the kind's own 15", () => {
    const wipe = { kind: "wipe" as const, frames: 9, direction: "up" as const, ease: "ease_out" as const };
    expect(withSoftness(wipe, 40)).toEqual({ ...wipe, softness: 0.4 });
    expect(withSoftness(wipe, 0)).toEqual({ ...wipe, softness: 0 });
    expect(withSoftness(wipe, 250)).toEqual({ ...wipe, softness: 1 });
    expect(withSoftness(wipe, -5)).toEqual({ ...wipe, softness: 0 });
    expect(withSoftness(wipe, 33.4)).toEqual({ ...wipe, softness: 0.33 });
    expect(withSoftness({ ...wipe, softness: 0.4 }, 15)).toEqual(wipe);
    for (const percent of [0, 15, 40, 100]) expect(Transition.safeParse(withSoftness(wipe, percent)).success).toBe(true);
  });
});

describe("picking a kind", () => {
  it("fills the extras each kind needs and keeps the length", () => {
    expect(pickTransition(null, "slide", 30)).toEqual({ kind: "slide", frames: 15, direction: "left" });
    expect(pickTransition({ kind: "fade", frames: 20 }, "dip", 30)).toEqual({ kind: "dip", frames: 20, color: "#000000" });
    expect(pickTransition({ kind: "slide", frames: 9, direction: "up" }, "zoom", 30)).toEqual({ kind: "zoom", frames: 9 });
    expect(pickEmphasis(null, "highlight_word")).toEqual({ preset: "highlight_word", color: "#FFD400" });
    expect(pickEmphasis({ preset: "highlight_word", color: "#ff0000" }, "pulse")).toEqual({ preset: "pulse" });
  });
  it("offers the kinds in the order the project knows them, the newer ones after the first six and Custom last", () => {
    expect(TRANSITION_KINDS.map((k) => k.value)).toEqual(TransitionKind.options);
    expect(TRANSITION_KINDS.map((k) => k.label)).toEqual(["Fade", "Crossfade", "Slide", "Zoom", "Whip", "Dip to color", "Spin", "Blur", "Flash", "Wipe", "Iris", "Push", "Custom"]);
    // The two that are nothing without a clip before this one are ways in only.
    expect(TRANSITION_KINDS.filter((k) => !k.out).map((k) => k.value)).toEqual(["crossfade", "push"]);
  });
  it("a side's menu is the kinds that go that way, and a shape, a light or a nest, which has no clip before it to take over from, is offered neither way-in-only kind", () => {
    const values = (kinds: { value: string }[]) => kinds.map((k) => k.value);
    expect(values(transitionKinds("in", "video"))).toEqual(TransitionKind.options);
    expect(values(transitionKinds("out", "video"))).toEqual(TransitionKind.options.filter((kind) => kind !== "crossfade" && kind !== "push"));
    expect(values(transitionKinds("in", "shape"))).toEqual(values(transitionKinds("out", "video")));
    expect(values(transitionKinds("out", "shape"))).toEqual(values(transitionKinds("out", "video")));
    expect(values(transitionKinds("in", "light"))).toEqual(values(transitionKinds("out", "video")));
    expect(values(transitionKinds("out", "light"))).toEqual(values(transitionKinds("out", "video")));
    // A nest is drawn over what is under it as a shape is: only a video or an image takes over from the clip before.
    expect(values(transitionKinds("in", "nest"))).toEqual(values(transitionKinds("out", "video")));
    expect(values(transitionKinds("out", "nest"))).toEqual(values(transitionKinds("out", "video")));
    expect(values(transitionKinds("in", undefined))).toEqual(TransitionKind.options);
    // Whatever a menu offers a shape, the project takes on one.
    for (const side of ["in", "out"] as const) for (const kind of transitionKinds(side, "shape")) expect(kind[side], kind.value).toBe(true);
    for (const side of ["in", "out"] as const) for (const kind of transitionKinds(side, "light")) expect(kind[side], kind.value).toBe(true);
  });
  it("a wipe and a push go left unless told another way, keeping a slide's direction but not a spin's; an iris has none", () => {
    expect(pickTransition(null, "wipe", 30)).toEqual({ kind: "wipe", frames: 15, direction: "left" });
    expect(pickTransition(null, "push", 30)).toEqual({ kind: "push", frames: 15, direction: "left" });
    expect(pickTransition(null, "iris", 30)).toEqual({ kind: "iris", frames: 15 });
    expect(pickTransition({ kind: "slide", frames: 9, direction: "up" }, "wipe", 30)).toEqual({ kind: "wipe", frames: 9, direction: "up" });
    expect(pickTransition({ kind: "wipe", frames: 9, direction: "down" }, "push", 30)).toEqual({ kind: "push", frames: 9, direction: "down" });
    expect(pickTransition({ kind: "push", frames: 9, direction: "right" }, "whip", 30)).toEqual({ kind: "whip", frames: 9, direction: "right" });
    expect(pickTransition({ kind: "spin", frames: 9, direction: "left" }, "wipe", 30)).toEqual({ kind: "wipe", frames: 9, direction: "left" });
    expect(pickTransition({ kind: "spin", frames: 9 }, "push", 30)).toEqual({ kind: "push", frames: 9, direction: "left" });
    expect(pickTransition({ kind: "wipe", frames: 9, direction: "up" }, "iris", 30)).toEqual({ kind: "iris", frames: 9 });
  });
  it("a softness goes from a wipe to an iris and back, and to no other kind", () => {
    const soft = { kind: "wipe" as const, frames: 9, direction: "up" as const, softness: 0.4 };
    expect(pickTransition(soft, "iris", 30)).toEqual({ kind: "iris", frames: 9, softness: 0.4 });
    expect(pickTransition({ kind: "iris", frames: 9, softness: 0 }, "wipe", 30)).toEqual({ kind: "wipe", frames: 9, direction: "left", softness: 0 });
    expect(pickTransition(soft, "wipe", 30)).toEqual(soft);
    expect(pickTransition(soft, "push", 30)).toEqual({ kind: "push", frames: 9, direction: "up" });
    expect(pickTransition(soft, "fade", 30)).toEqual({ kind: "fade", frames: 9 });
    expect(pickTransition({ ...soft, curve: [0.4, 0, 0.2, 1] }, "iris", 30)).toEqual({ kind: "iris", frames: 9, softness: 0.4, curve: [0.4, 0, 0.2, 1] });
  });
  it("every kind picked is a transition the project takes, from nothing and from any other kind", () => {
    const starts = [null, ...TransitionKind.options.map((kind) => pickTransition(null, kind, 30))];
    for (const prev of starts) for (const kind of TransitionKind.options) expect(Transition.safeParse(pickTransition(prev, kind, 30)).success, `${prev?.kind} to ${kind}`).toBe(true);
  });
  it("a custom one starts a little smaller and see-through, and keeps its own far end when picked again", () => {
    expect(pickTransition(null, "custom", 30)).toEqual({ kind: "custom", frames: 15, from: { scale: 0.8, opacity: 0 } });
    expect(pickTransition(null, "custom", 30).from).not.toBe(CUSTOM_START);
    const mine = { kind: "custom" as const, frames: 9, from: { x: -1 } };
    expect(pickTransition(mine, "custom", 30)).toEqual(mine);
    // No other kind takes a far end.
    expect(pickTransition(mine, "fade", 30)).toEqual({ kind: "fade", frames: 9 });
  });
  it("a flash starts white and a dip black, each keeping only its own color; a spin keeps only its own direction", () => {
    expect(pickTransition(null, "flash", 30)).toEqual({ kind: "flash", frames: 15, color: "#ffffff" });
    expect(pickTransition({ kind: "dip", frames: 9, color: "#000000" }, "flash", 30)).toEqual({ kind: "flash", frames: 9, color: "#ffffff" });
    expect(pickTransition({ kind: "flash", frames: 9, color: "#ffd9a0" }, "flash", 30)).toEqual({ kind: "flash", frames: 9, color: "#ffd9a0" });
    expect(pickTransition({ kind: "flash", frames: 9, color: "#ffd9a0" }, "dip", 30)).toEqual({ kind: "dip", frames: 9, color: "#000000" });
    expect(pickTransition({ kind: "dip", frames: 9, color: "#112233" }, "dip", 30)).toEqual({ kind: "dip", frames: 9, color: "#112233" });
    expect(pickTransition({ kind: "slide", frames: 9, direction: "left" }, "spin", 30)).toEqual({ kind: "spin", frames: 9 });
    expect(pickTransition({ kind: "spin", frames: 9, direction: "left" }, "spin", 30)).toEqual({ kind: "spin", frames: 9, direction: "left" });
    expect(pickTransition({ kind: "spin", frames: 9, direction: "left" }, "slide", 30)).toEqual({ kind: "slide", frames: 9, direction: "left" });
    expect(pickTransition({ kind: "spin", frames: 9 }, "whip", 30)).toEqual({ kind: "whip", frames: 9, direction: "left" });
  });
  it("the ease or the curve goes with it to any kind, the curve alone when it has both", () => {
    expect(pickTransition({ kind: "slide", frames: 9, direction: "up", ease: "ease_in_out" }, "zoom", 30)).toEqual({ kind: "zoom", frames: 9, ease: "ease_in_out" });
    expect(pickTransition({ kind: "fade", frames: 9, curve: [0.4, 0, 0.2, 1] }, "custom", 30)).toEqual({ kind: "custom", frames: 9, from: { scale: 0.8, opacity: 0 }, curve: [0.4, 0, 0.2, 1] });
    expect(pickTransition({ kind: "fade", frames: 9, ease: "ease_in", curve: [0.4, 0, 0.2, 1] }, "dip", 30)).toEqual({ kind: "dip", frames: 9, color: "#000000", curve: [0.4, 0, 0.2, 1] });
  });
  it("keeps an emphasis's amount and speed from shake to pulse, and nothing else", () => {
    expect(pickEmphasis({ preset: "shake", amount: 0.5, speed: 2 }, "pulse")).toStrictEqual({ preset: "pulse", amount: 0.5, speed: 2 });
    expect(pickEmphasis({ preset: "pulse", speed: 0.5 }, "shake")).toStrictEqual({ preset: "shake", speed: 0.5 });
    expect(pickEmphasis({ preset: "highlight_word", color: "#ff0000", amount: 2 }, "shake")).toStrictEqual({ preset: "shake" });
  });
});

describe("a transition's ease", () => {
  it("shows as nothing while the kind travels its own way, as its ease, or as a custom curve, which wins", () => {
    expect(transitionEase({ kind: "fade", frames: 9 })).toBe("");
    expect(transitionEase({ kind: "fade", frames: 9, ease: "ease_out" })).toBe("ease_out");
    expect(transitionEase({ kind: "fade", frames: 9, ease: "hold" })).toBe("hold");
    expect(transitionEase({ kind: "fade", frames: 9, ease: "ease_out", curve: [0.4, 0, 0.2, 1] })).toBe(CUSTOM_CURVE);
  });
  it("is one of an ease, a curve, or neither: choosing one takes the other off and keeps the rest", () => {
    const slide = { kind: "slide" as const, frames: 9, direction: "up" as const };
    expect(withTransitionEase(slide, "ease_in")).toStrictEqual({ ...slide, ease: "ease_in" });
    expect(withTransitionEase({ ...slide, ease: "ease_in" }, CUSTOM_CURVE)).toStrictEqual({ ...slide, curve: START_CURVE });
    expect(withTransitionEase({ ...slide, curve: [0.1, 0.2, 0.3, 0.4] }, CUSTOM_CURVE)).toStrictEqual({ ...slide, curve: [0.1, 0.2, 0.3, 0.4] });
    expect(withTransitionEase({ ...slide, curve: [0.1, 0.2, 0.3, 0.4] }, "linear")).toStrictEqual({ ...slide, ease: "linear" });
    expect(withTransitionEase({ ...slide, ease: "ease_in", curve: [0.1, 0.2, 0.3, 0.4] }, "")).toStrictEqual(slide);
    const custom = { kind: "custom" as const, frames: 9, from: { x: 1 } };
    expect(withTransitionEase(custom, "ease_out")).toStrictEqual({ ...custom, ease: "ease_out" });
    expect(EASES.map((e) => e.value)).toEqual(["linear", "ease_in", "ease_out", "ease_in_out"]);
  });
});

describe("a custom transition's far end", () => {
  const custom = (from: Record<string, number>) => ({ kind: "custom" as const, frames: 9, from });
  it("is shown in percents of the frame and of the clip, degrees and pixels, each part at rest when left out", () => {
    const t = custom({ x: -0.25, scale: 1.4, rotation: -90, opacity: 0.2, blur: 30 });
    expect(FROM_FIELDS.map((f) => [f.label, fromShown(t, f.key), f.suffix])).toEqual([
      ["X", -25, "%"],
      ["Y", 0, "%"],
      ["Scale", 140, "%"],
      ["Rotation", -90, "°"],
      ["Opacity", 20, "%"],
      ["Blur", 30, "px"],
    ]);
    expect(FROM_FIELDS.map((f) => fromShown(custom({}), f.key))).toEqual([0, 0, 100, 0, 100, 0]);
    expect(fromShown(custom({ x: 1 / 3 }), "x")).toBe(33.3);
  });
  it("takes one part from what was typed, held to what the project takes, and leaves a part at rest out", () => {
    expect(withFrom(custom({ opacity: 0 }), "x", 50)).toStrictEqual(custom({ opacity: 0, x: 0.5 }));
    expect(withFrom(custom({ opacity: 0 }), "opacity", 100)).toStrictEqual(custom({}));
    expect(withFrom(custom({ x: 0.5 }), "x", 0)).toStrictEqual(custom({}));
    expect(withFrom(custom({}), "scale", 100)).toStrictEqual(custom({}));
    expect(withFrom(custom({}), "scale", 12.5)).toStrictEqual(custom({ scale: 0.125 }));
    for (const field of FROM_FIELDS) {
      for (const typed of [-1e6, field.min, field.max, 1e6, 33.333]) expect(Transition.safeParse(withFrom(custom({}), field.key, typed)).success, `${field.key} ${typed}`).toBe(true);
    }
    expect(withFrom(custom({}), "rotation", 9999).from).toEqual({ rotation: 720 });
    expect(withFrom(custom({}), "y", -9999).from).toEqual({ y: -2 });
    // What it is set from is left as it was.
    const before = custom({ x: 1 });
    withFrom(before, "x", 0);
    expect(before.from).toEqual({ x: 1 });
  });
});

describe("emphasis amount and speed", () => {
  it("are shown as whole percents, 100 when left out", () => {
    expect(emphasisPercent({ preset: "shake" }, "amount")).toBe(100);
    expect(emphasisPercent({ preset: "shake", amount: 0.37, speed: 2.5 }, "amount")).toBe(37);
    expect(emphasisPercent({ preset: "shake", amount: 0.37, speed: 2.5 }, "speed")).toBe(250);
  });
  it("are kept as factors, whole percents and in range, and 100% as no value", () => {
    const shake = { preset: "shake" as const };
    expect(withEmphasisPercent(shake, "amount", 50)).toStrictEqual({ preset: "shake", amount: 0.5 });
    expect(withEmphasisPercent(shake, "amount", 33.6)).toStrictEqual({ preset: "shake", amount: 0.34 });
    expect(withEmphasisPercent(shake, "amount", 0)).toStrictEqual({ preset: "shake", amount: 0.1 });
    expect(withEmphasisPercent(shake, "amount", 1000)).toStrictEqual({ preset: "shake", amount: 3 });
    expect(withEmphasisPercent(shake, "speed", 10)).toStrictEqual({ preset: "shake", speed: 0.25 });
    expect(withEmphasisPercent(shake, "speed", 1000)).toStrictEqual({ preset: "shake", speed: 4 });
    expect(withEmphasisPercent({ preset: "pulse", amount: 2, speed: 3 }, "amount", 100)).toStrictEqual({ preset: "pulse", speed: 3 });
  });
  it("send the whole emphasis, and nothing when it is unchanged", () => {
    const shaking = text("x1", 0, 60, { emphasis: { preset: "shake", amount: 0.5 } }) as TextClip;
    expect(emphasisOps(shaking, withEmphasisPercent(shaking.emphasis!, "speed", 200))).toEqual([
      { op: "update_clip", clipId: "x1", patch: { emphasis: { preset: "shake", amount: 0.5, speed: 2 } } },
    ]);
    expect(emphasisOps(shaking, withEmphasisPercent(shaking.emphasis!, "amount", 50))).toEqual([]);
  });
});
