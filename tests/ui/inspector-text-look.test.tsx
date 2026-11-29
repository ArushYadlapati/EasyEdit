// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Inspector } from "@/components/editor/inspector";
import { findClip } from "@/lib/editor/store";
import type { TextClip } from "@/lib/timeline";
import { makeStore } from "../editor/fixtures";
import { act, fireEvent, render, screen } from "../helpers/dom";
import { openEverySection } from "../helpers/folds";

beforeEach(openEverySection);

// The sample project's title x1 ("hi", white, 64 px) selected, with the inspector open on it.
function show(canEdit = true) {
  const store = makeStore({ canEdit });
  store.getState().select(["x1"]);
  render(<EditorProvider store={store}><Inspector /></EditorProvider>);
  const style = () => (findClip(store.getState().doc, "x1")!.clip as TextClip).style;
  return { store, style };
}
const flip = (name: string) => fireEvent.click(screen.getByRole("switch", { name }));
const isOn = (name: string) => screen.getByRole("switch", { name }).getAttribute("aria-checked") === "true";
function type(label: string, value: string) {
  const box = screen.getByLabelText(label);
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
}

it("a new text has no gradient and no glow, and wraps: their fields are folded away", () => {
  show();
  expect([isOn("Gradient"), isOn("Glow"), isOn("Wrap lines")]).toEqual([false, false, true]);
  for (const label of ["To color", "Angle", "Glow color", "Glow size", "Glow strength"]) expect(screen.queryByLabelText(label)).toBeNull();
});

it("Gradient shows the colour the fill travels to and its angle, and each saves a style change", () => {
  const { store, style } = show();
  flip("Gradient");
  expect(store.getState().queue).toMatchObject([{ label: "style change", ops: [{ op: "update_clip", clipId: "x1", patch: { style: { gradientColor: "#737373" } } }] }]);
  expect(isOn("Gradient")).toBe(true);
  expect((screen.getByLabelText("To color") as HTMLInputElement).value).toBe("#737373");
  expect((screen.getByLabelText("Angle") as HTMLInputElement).value).toBe("90");
  type("Angle", "45");
  expect(style().gradientAngle).toBe(45);
  const hex = screen.getByLabelText("To color hex");
  fireEvent.change(hex, { target: { value: "#ff8800" } });
  fireEvent.blur(hex);
  expect(style().gradientColor).toBe("#ff8800");
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["style change", "style change", "style change"]);
  // Off takes the second colour away and folds the fields; the angle is kept for the next time.
  flip("Gradient");
  expect(style()).toMatchObject({ gradientColor: null, gradientAngle: 45 });
  expect(screen.queryByLabelText("Angle")).toBeNull();
});

it("Glow shows its colour, size and strength", () => {
  const { store, style } = show();
  flip("Glow");
  expect(store.getState().queue).toMatchObject([{ label: "style change", ops: [{ op: "update_clip", clipId: "x1", patch: { style: { glowColor: "#ffffff", glowSize: 16 } } }] }]);
  expect((screen.getByLabelText("Glow color") as HTMLInputElement).value).toBe("#ffffff");
  expect((screen.getByLabelText("Glow size") as HTMLInputElement).value).toBe("16");
  expect((screen.getByLabelText("Glow strength") as HTMLInputElement).value).toBe("100");
  type("Glow size", "40");
  type("Glow strength", "250");
  expect(style()).toMatchObject({ glowColor: "#ffffff", glowSize: 40, glowStrength: 2.5 });
  flip("Glow");
  expect(style()).toMatchObject({ glowColor: null, glowSize: 40, glowStrength: 2.5 });
  expect(screen.queryByLabelText("Glow size")).toBeNull();
});

it("Wrap lines turns the wrapping off and on", () => {
  const { store, style } = show();
  flip("Wrap lines");
  expect(store.getState().queue).toMatchObject([{ label: "style change", ops: [{ op: "update_clip", clipId: "x1", patch: { style: { wrap: false } } }] }]);
  expect(isOn("Wrap lines")).toBe(false);
  flip("Wrap lines");
  expect(style().wrap).toBe(true);
});

it("a viewer sees the switches and cannot flip them", () => {
  const { store } = show(false);
  for (const name of ["Gradient", "Glow", "Wrap lines"]) {
    expect((screen.getByRole("switch", { name }) as HTMLButtonElement).disabled).toBe(true);
    flip(name);
  }
  expect(store.getState().queue).toEqual([]);
});

it("Letter spacing has a keyframe diamond: it keys the spacing at the playhead, and the field then edits that keyframe", () => {
  const { store } = show();
  const clip = () => findClip(store.getState().doc, "x1")!.clip as TextClip;
  type("Letter spacing", "20");
  act(() => store.getState().seek(12));
  fireEvent.click(screen.getByRole("button", { name: "Add Letter spacing keyframe" }));
  expect(clip().keyframes!.letterSpacing).toEqual([{ at: 12, value: 0.2 }]);
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "keyframe" });
  expect(screen.getByRole("button", { name: "Remove Letter spacing keyframe" })).toBeTruthy();
  // A value typed further on makes a second keyframe there; the style's own spacing stays as it was.
  act(() => store.getState().seek(30));
  type("Letter spacing", "60");
  expect(clip().keyframes!.letterSpacing).toEqual([{ at: 12, value: 0.2 }, { at: 30, value: 0.6 }]);
  expect(clip().style.letterSpacing).toBe(0.2);
  // Between the two it shows what the text has there.
  act(() => store.getState().seek(21));
  expect((screen.getByLabelText("Letter spacing") as HTMLInputElement).value).toBe("40");
});

it("a viewer sees the diamond and cannot use it", () => {
  show(false);
  expect((screen.getByRole("button", { name: "Add Letter spacing keyframe" }) as HTMLButtonElement).disabled).toBe(true);
});
