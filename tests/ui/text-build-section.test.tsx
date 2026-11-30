// @vitest-environment happy-dom
// A text's build (what an animation moves, the overlap, the order, a custom state) and its shine, in the Effects tab.
import { expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { EffectsPanel } from "@/components/editor/effects-panel";
import { findClip, viewDoc } from "@/lib/editor/store";
import type { Clip, TextClip } from "@/lib/timeline";
import { fireEvent, render, screen } from "../helpers/dom";
import { makeStore, sampleDoc } from "../editor/fixtures";

// extra: fields put on x1, the first text clip, before the panel opens.
function open(extra: Record<string, unknown> = {}, canEdit = true) {
  const doc = sampleDoc();
  doc.tracks[1].clips = doc.tracks[1].clips.map((c) => (c.id === "x1" ? ({ ...c, ...extra } as Clip) : c));
  const store = makeStore({ canEdit, doc });
  store.getState().select(["x1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  const clip = () => findClip(viewDoc(store.getState()), "x1")!.clip as TextClip;
  return { store, clip };
}
const options = (label: string) => [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.textContent);
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const shown = (label: string) => (screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement).value;
function type(label: string, value: string) {
  const box = screen.getByLabelText(label);
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: "Enter" });
}

it("a text with no animation shows no build controls", () => {
  open();
  for (const label of ["In animate", "In overlap", "In order", "In x", "Out animate"]) expect(screen.queryByLabelText(label)).toBeNull();
  expect(options("Transition in")).toEqual(["None", "Fade", "Pop", "Slide up", "Slide down", "Slide left", "Slide right", "Typewriter", "Scale punch", "Custom"]);
  expect(options("Transition out")).toEqual(["None", "Fade", "Pop", "Slide up", "Slide down", "Slide left", "Slide right", "Custom"]);
});

it("an animation says what it moves: the whole text until told otherwise", () => {
  const { store, clip } = open({ animationIn: { preset: "fade", frames: 15 } });
  expect(options("In animate")).toEqual(["Whole text", "Line", "Word", "Letter"]);
  expect(shown("In animate")).toBe("clip");
  // The whole text has no pieces to overlap or put in order.
  expect(screen.queryByLabelText("In overlap")).toBeNull();
  expect(screen.queryByLabelText("In order")).toBeNull();
  pick("In animate", "letter");
  expect(store.getState().queue).toMatchObject([{ label: "text animation", ops: [{ op: "update_clip", clipId: "x1", patch: { animationIn: { preset: "fade", frames: 15, by: "letter" } } }] }]);
  expect(clip().animationIn).toEqual({ preset: "fade", frames: 15, by: "letter" });
  expect(shown("In overlap")).toBe("50");
  expect(options("In order")).toEqual(["First to last", "Last to first", "Middle out", "Ends in", "Shuffled"]);
  expect(shown("In order")).toBe("forward");
});

it("Overlap and Order each save the whole animation as one change", () => {
  const { store, clip } = open({ animationOut: { preset: "pop", frames: 15, by: "word" } });
  type("Out overlap", "80");
  expect(clip().animationOut).toEqual({ preset: "pop", frames: 15, by: "word", stagger: 0.2 });
  pick("Out order", "center");
  expect(clip().animationOut).toEqual({ preset: "pop", frames: 15, by: "word", stagger: 0.2, order: "center" });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["text animation", "text animation"]);
  // Back to the whole text: the overlap and the order go with the pieces.
  pick("Out animate", "clip");
  expect(clip().animationOut).toEqual({ preset: "pop", frames: 15 });
  expect(screen.queryByLabelText("Out overlap")).toBeNull();
});

it("changing the preset or the length keeps what it moves", () => {
  const { clip } = open({ animationIn: { preset: "fade", frames: 15, by: "letter", stagger: 0.2, order: "random" } });
  pick("Transition in", "pop");
  expect(clip().animationIn).toEqual({ preset: "pop", frames: 15, by: "letter", stagger: 0.2, order: "random" });
  type("In length", "1");
  expect(clip().animationIn).toEqual({ preset: "pop", frames: 30, by: "letter", stagger: 0.2, order: "random" });
});

it("a typewriter is not asked what it moves", () => {
  const { clip } = open({ animationIn: { preset: "fade", frames: 15, by: "word" } });
  pick("Transition in", "typewriter");
  expect(clip().animationIn).toEqual({ preset: "typewriter", frames: 15 });
  expect(screen.queryByLabelText("In animate")).toBeNull();
  expect(screen.getByLabelText("In length")).toBeTruthy();
});

it("Custom shows where the text starts from, and each part saves the whole animation", () => {
  const { store, clip } = open();
  pick("Transition in", "custom");
  expect(clip().animationIn).toEqual({ preset: "custom", frames: 15, from: { y: 0.5, opacity: 0 } });
  expect(screen.getByText("Starts from")).toBeTruthy();
  expect(["In x", "In y", "In scale", "In rotation", "In opacity", "In blur"].map(shown)).toEqual(["0", "50", "100", "0", "0", "0"]);
  type("In x", "-100");
  type("In scale", "150");
  type("In rotation", "-30");
  type("In blur", "12");
  expect(clip().animationIn).toEqual({ preset: "custom", frames: 15, from: { x: -1, y: 0.5, scale: 1.5, rotation: -30, opacity: 0, blur: 12 } });
  // A part back at rest is left out.
  type("In y", "0");
  type("In opacity", "100");
  expect(clip().animationIn!.from).toEqual({ x: -1, scale: 1.5, rotation: -30, blur: 12 });
  expect(store.getState().queue.every((edit) => edit.label === "text animation")).toBe(true);
  expect(store.getState().queue).toHaveLength(7);
});

it("on the way out Custom shows where the text ends", () => {
  open({ animationOut: { preset: "custom", frames: 15, by: "letter", from: { y: -1, opacity: 0 } } });
  expect(screen.getByText("Ends at")).toBeTruthy();
  expect(screen.queryByText("Starts from")).toBeNull();
  expect(shown("Out y")).toBe("-100");
  expect(shown("Out animate")).toBe("letter");
});

it("an ease an agent set is kept through every change made here", () => {
  const { clip } = open({ animationIn: { preset: "custom", frames: 15, by: "word", ease: "ease_in_out", from: { opacity: 0 } } });
  type("In overlap", "0");
  pick("In order", "edges");
  type("In y", "100");
  pick("Transition in", "fade");
  expect(clip().animationIn).toEqual({ preset: "fade", frames: 15, by: "word", stagger: 1, order: "edges", ease: "ease_in_out" });
});

it("Shine is a switch that shows its fields, and starts once the text is in", () => {
  const { store, clip } = open({ animationIn: { preset: "fade", frames: 12 } });
  const flip = () => fireEvent.click(screen.getByRole("switch", { name: "Shine" }));
  expect(screen.getByRole("switch", { name: "Shine" }).getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByLabelText("Shine length")).toBeNull();
  flip();
  expect(store.getState().queue).toMatchObject([{ label: "shine", ops: [{ op: "update_clip", clipId: "x1", patch: { shine: { at: 12, frames: 24 } } }] }]);
  expect(["Shine starts at", "Shine length", "Shine repeat every", "Shine angle", "Shine width", "Shine strength"].map(shown)).toEqual(["0.4", "0.8", "0", "20", "25", "80"]);
  expect((screen.getByLabelText("Shine color") as HTMLInputElement).value).toBe("#ffffff");
  flip();
  expect(clip().shine).toBeNull();
  expect(screen.queryByLabelText("Shine length")).toBeNull();
});

it("each of a shine's fields saves the whole shine", () => {
  const { store, clip } = open({ shine: { at: 0, frames: 24 } });
  type("Shine starts at", "1");
  type("Shine length", "0.5");
  type("Shine repeat every", "2");
  type("Shine angle", "-30");
  type("Shine width", "40");
  type("Shine strength", "60");
  const hex = screen.getByLabelText("Shine color hex");
  fireEvent.change(hex, { target: { value: "#ffe9a8" } });
  fireEvent.blur(hex);
  expect(clip().shine).toEqual({ at: 30, frames: 15, every: 60, angle: -30, width: 0.4, strength: 0.6, color: "#ffe9a8" });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(Array(7).fill("shine"));
  // Repeat every 0 crosses once.
  type("Shine repeat every", "0");
  expect(clip().shine).not.toHaveProperty("every");
});

it("a viewer sees a build and a shine and can change neither", () => {
  open({ animationIn: { preset: "custom", frames: 15, by: "letter", from: { opacity: 0 } }, shine: { at: 0, frames: 24 } }, false);
  for (const label of ["In animate", "In overlap", "In order", "In x", "In blur", "Shine starts at", "Shine strength", "Shine color", "Shine color hex"]) {
    expect((screen.getByLabelText(label) as HTMLInputElement).disabled, label).toBe(true);
  }
  expect((screen.getByRole("switch", { name: "Shine" }) as HTMLButtonElement).disabled).toBe(true);
  for (const control of document.querySelectorAll("select, input, button[role=switch]")) expect(control.hasAttribute("data-edit-control")).toBe(true);
});

it("a video has none of this", () => {
  const store = makeStore();
  store.getState().select(["c1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  expect(screen.queryByRole("switch", { name: "Shine" })).toBeNull();
  // Its menu is the transitions, Custom there being a custom transition's own, and none of a text's ways in is in it.
  const menu = options("Transition in");
  for (const preset of ["Pop", "Typewriter", "Scale punch"]) expect(menu).not.toContain(preset);
  // A custom transition has its own far end, with nothing of a text's build.
  pick("Transition in", "custom");
  expect(screen.getByRole("group", { name: "Where it starts" })).toBeTruthy();
  for (const label of ["In animate", "In overlap", "In order"]) expect(screen.queryByLabelText(label)).toBeNull();
  expect(screen.queryByText(/percent of the font size/)).toBeNull();
});
