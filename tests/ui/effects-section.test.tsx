// @vitest-environment happy-dom
// Transitions and Animation, in the Effects tab.
import { expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { EffectsPanel } from "@/components/editor/effects-panel";
import { SWATCH_BOX } from "@/components/ui/cx";
import { findClip, viewDoc } from "@/lib/editor/store";
import { DEFAULT_TRANSFORM, type Clip, type MediaClip, type NestClip, type TextClip } from "@/lib/timeline";
import { fireEvent, render, screen } from "../helpers/dom";
import { makeStore, sampleDoc, video } from "../editor/fixtures";

// extra: fields put on x1, the first text clip, before the panel opens.
function open(id: string, canEdit = true, extra: Record<string, unknown> = {}) {
  const doc = sampleDoc();
  doc.tracks[1].clips = doc.tracks[1].clips.map((c) => (c.id === "x1" ? ({ ...c, ...extra } as Clip) : c));
  const store = makeStore({ canEdit, doc });
  store.getState().select([id]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  return store;
}

const options = (label: string) => [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.textContent);
const emphasisOf = (store: ReturnType<typeof open>) => (findClip(viewDoc(store.getState()), "x1")!.clip as TextClip).emphasis;
function type(label: string, value: string) {
  const box = screen.getByLabelText(label);
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: "Enter" });
}

it("a video clip has Transitions, and choosing Fade sends the whole transition", () => {
  const store = open("c1");
  expect(screen.getByText("Transitions")).toBeTruthy();
  expect(screen.queryByLabelText("Emphasis")).toBeNull(); // text only
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "fade" } });
  expect(store.getState().queue).toMatchObject([
    { label: "transition", ops: [{ op: "update_clip", clipId: "c1", patch: { transitionIn: { kind: "fade", frames: 15 } } }] },
  ]);
});

it("Slide gets a direction, and Crossfade is not offered for Out", () => {
  const store = open("c1");
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "slide" } });
  expect(store.getState().queue[0]).toMatchObject({ ops: [{ patch: { transitionIn: { kind: "slide", frames: 15, direction: "left" } } }] });
  expect(screen.getByLabelText("In direction")).toBeTruthy();
  const out = screen.getByLabelText("Transition out") as HTMLSelectElement;
  expect([...out.options].map((o) => o.textContent)).not.toContain("Crossfade");
});

it("None sends null", () => {
  const store = open("c1");
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "fade" } });
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "" } });
  expect(findClip(viewDoc(store.getState()), "c1")!.clip).toMatchObject({ transitionIn: null });
});

it("a text clip's section is called Transitions too, with its own presets and Emphasis", () => {
  const store = open("x1");
  expect(screen.getByRole("heading", { name: "Transitions" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Animation" })).toBeNull();
  expect([...(screen.getByLabelText("Transition in") as HTMLSelectElement).options].map((o) => o.textContent)).toContain("Typewriter");
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "pop" } });
  fireEvent.change(screen.getByLabelText("Emphasis"), { target: { value: "pulse" } });
  expect(store.getState().queue).toMatchObject([
    { label: "text animation", ops: [{ patch: { animationIn: { preset: "pop", frames: 15 } } }] },
    { label: "text animation", ops: [{ patch: { emphasis: { preset: "pulse" } } }] },
  ]);
});

it("Emphasis offers Shake and Pulse, and no longer Highlight word", () => {
  open("x1");
  expect(options("Emphasis")).toEqual(["None", "Shake", "Pulse"]);
  expect(screen.queryByLabelText("Highlight color")).toBeNull();
  expect(screen.queryByLabelText("Emphasis amount")).toBeNull();
});

it("a clip that already highlights its words shows it, with its color, until another emphasis replaces it", () => {
  const store = open("x1", true, { emphasis: { preset: "highlight_word", color: "#00ff00" } });
  expect(options("Emphasis")).toEqual(["None", "Shake", "Pulse", "Highlight word"]);
  expect((screen.getByLabelText("Emphasis") as HTMLSelectElement).value).toBe("highlight_word");
  expect(screen.getByText(/No longer offered/)).toBeTruthy();
  // The same color box as the inspector's and the brand kit's.
  expect(screen.getByLabelText("Highlight color").className).toBe(SWATCH_BOX);
  expect((screen.getByLabelText("Highlight color hex") as HTMLInputElement).value).toBe("#00ff00");
  // Its color can still be changed.
  type("Highlight color hex", "#ff0000");
  expect(emphasisOf(store)).toStrictEqual({ preset: "highlight_word", color: "#ff0000" });
  // A highlight has no amount or speed.
  expect(screen.queryByLabelText("Emphasis amount")).toBeNull();

  fireEvent.change(screen.getByLabelText("Emphasis"), { target: { value: "shake" } });
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "text animation", ops: [{ patch: { emphasis: { preset: "shake" } } }] });
  expect(emphasisOf(store)).toStrictEqual({ preset: "shake" });
  expect(options("Emphasis")).toEqual(["None", "Shake", "Pulse"]);
  expect(screen.queryByLabelText("Highlight color")).toBeNull();
  expect(screen.queryByText(/No longer offered/)).toBeNull();
});

it("a shake's amount and speed are percents of its own look, each one undo step, and 100% keeps no value", () => {
  const store = open("x1");
  fireEvent.change(screen.getByLabelText("Emphasis"), { target: { value: "shake" } });
  expect((screen.getByLabelText("Emphasis amount") as HTMLInputElement).value).toBe("100");
  expect((screen.getByLabelText("Emphasis speed") as HTMLInputElement).value).toBe("100");

  type("Emphasis amount", "50");
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "text animation", ops: [{ op: "update_clip", clipId: "x1", patch: { emphasis: { preset: "shake", amount: 0.5 } } }] });
  type("Emphasis speed", "200");
  expect(emphasisOf(store)).toStrictEqual({ preset: "shake", amount: 0.5, speed: 2 });
  expect((screen.getByLabelText("Emphasis amount") as HTMLInputElement).value).toBe("50");
  expect(store.getState().undoStack).toHaveLength(3);

  // Typed past its range, a field stops at its end; back at 100% the field is left out, as an older project has it.
  type("Emphasis speed", "900");
  expect(emphasisOf(store)).toStrictEqual({ preset: "shake", amount: 0.5, speed: 4 });
  type("Emphasis amount", "1");
  expect(emphasisOf(store)).toStrictEqual({ preset: "shake", amount: 0.1, speed: 4 });
  type("Emphasis amount", "100");
  type("Emphasis speed", "100");
  expect(emphasisOf(store)).toStrictEqual({ preset: "shake" });

  // A pulse takes them too, and a shake turned into one keeps them.
  type("Emphasis amount", "40");
  fireEvent.change(screen.getByLabelText("Emphasis"), { target: { value: "pulse" } });
  expect(emphasisOf(store)).toStrictEqual({ preset: "pulse", amount: 0.4 });
  expect((screen.getByLabelText("Emphasis amount") as HTMLInputElement).value).toBe("40");

  fireEvent.change(screen.getByLabelText("Emphasis"), { target: { value: "" } });
  expect(emphasisOf(store)).toBeNull();
  expect(screen.queryByLabelText("Emphasis amount")).toBeNull();
});

it("a viewer's controls are disabled", () => {
  open("c1", false);
  expect((screen.getByLabelText("Transition in") as HTMLSelectElement).disabled).toBe(true);
});

it("a viewer sees a text clip's emphasis, amount and speed, and can change none of them", () => {
  open("x1", false, { emphasis: { preset: "pulse", amount: 0.5, speed: 1.5 } });
  expect((screen.getByLabelText("Emphasis") as HTMLSelectElement).disabled).toBe(true);
  const amount = screen.getByLabelText("Emphasis amount") as HTMLInputElement;
  expect(amount.value).toBe("50");
  expect(amount.disabled).toBe(true);
  expect((screen.getByLabelText("Emphasis speed") as HTMLInputElement).value).toBe("150");
  expect((screen.getByLabelText("Emphasis speed") as HTMLInputElement).disabled).toBe(true);
});

// c1's transition on one side, as the project holds it now.
const transitionOf = (store: ReturnType<typeof open>, side: "transitionIn" | "transitionOut" = "transitionIn") =>
  (findClip(viewDoc(store.getState()), "c1")!.clip as MediaClip)[side];
// The curve's drawing, 200 px wide and 200 tall at the page's corner: half the height is the box, a quarter above
// and below is room to overshoot.
function boxed<T extends Element>(el: T): T {
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200, x: 0, y: 0, toJSON: () => ({}) });
  return el;
}

it("the In and Out menus offer the newer kinds after the first six, Custom last", () => {
  open("c1");
  expect(options("Transition in")).toEqual(["None", "Fade", "Crossfade", "Slide", "Zoom", "Whip", "Dip to color", "Spin", "Blur", "Flash", "Wipe", "Iris", "Push", "Custom"]);
  // A push, like a crossfade, takes over from the clip before: neither is a way out.
  expect(options("Transition out")).toEqual(["None", "Fade", "Slide", "Zoom", "Whip", "Dip to color", "Spin", "Blur", "Flash", "Wipe", "Iris", "Custom"]);
});

it("a Wipe has a direction and a softness, an Iris a softness alone, and a Push a direction alone", () => {
  const store = open("c1");
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "wipe" } });
  expect(transitionOf(store)).toEqual({ kind: "wipe", frames: 15, direction: "left" });
  expect(options("In direction")).toEqual(["Left", "Right", "Up", "Down"]);
  fireEvent.change(screen.getByLabelText("In direction"), { target: { value: "down" } });
  expect(transitionOf(store)).toEqual({ kind: "wipe", frames: 15, direction: "down" });
  // The softness it has when it says none is shown, and typing another saves the whole transition with it.
  expect((screen.getByLabelText("In softness") as HTMLInputElement).value).toBe("15");
  type("In softness", "40");
  expect(transitionOf(store)).toEqual({ kind: "wipe", frames: 15, direction: "down", softness: 0.4 });
  type("In softness", "400"); // more than an edge can be
  expect(transitionOf(store)).toEqual({ kind: "wipe", frames: 15, direction: "down", softness: 1 });
  // An iris keeps the softness and has no direction.
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "iris" } });
  expect(transitionOf(store)).toEqual({ kind: "iris", frames: 15, softness: 1 });
  expect(screen.queryByLabelText("In direction")).toBeNull();
  expect((screen.getByLabelText("In softness") as HTMLInputElement).value).toBe("100");
  type("In softness", "0");
  expect(transitionOf(store)).toEqual({ kind: "iris", frames: 15, softness: 0 });
  // Back at the kind's own, it is left out again.
  type("In softness", "15");
  expect(transitionOf(store)).toEqual({ kind: "iris", frames: 15 });
  // A push has a direction and no softness.
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "push" } });
  expect(transitionOf(store)).toEqual({ kind: "push", frames: 15, direction: "left" });
  expect(screen.getByLabelText("In direction")).toBeTruthy();
  expect(screen.queryByLabelText("In softness")).toBeNull();
  expect(screen.getByLabelText("In ease")).toBeTruthy();
  expect(store.getState().queue.every((edit) => edit.label === "transition")).toBe(true);
  // The way out has its own softness.
  fireEvent.change(screen.getByLabelText("Transition out"), { target: { value: "iris" } });
  type("Out softness", "60");
  expect(transitionOf(store, "transitionOut")).toEqual({ kind: "iris", frames: 15, softness: 0.6 });
});

it("a viewer sees a wipe's softness and cannot change it", () => {
  const doc = sampleDoc();
  doc.tracks[0].clips = doc.tracks[0].clips.map((c) => (c.id === "c1" ? ({ ...c, transitionIn: { kind: "wipe", frames: 12, softness: 0.5 } } as Clip) : c));
  const store = makeStore({ canEdit: false, doc });
  store.getState().select(["c1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  expect((screen.getByLabelText("In softness") as HTMLInputElement).value).toBe("50");
  for (const label of ["In softness", "In direction", "In ease"]) expect((screen.getByLabelText(label) as HTMLInputElement).disabled, label).toBe(true);
});

it("Custom shows where the clip starts, and each field saves the whole transition with that part changed", () => {
  const store = open("c1");
  expect(screen.queryByRole("group", { name: "Where it starts" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "custom" } });
  expect(transitionOf(store)).toEqual({ kind: "custom", frames: 15, from: { scale: 0.8, opacity: 0 } });
  expect(screen.getByRole("group", { name: "Where it starts" }).textContent).toContain("Starts from");
  const shown = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
  expect(["In x", "In y", "In scale", "In rotation", "In opacity", "In blur"].map(shown)).toEqual(["0", "0", "80", "0", "0", "0"]);
  type("In x", "-50");
  expect(transitionOf(store)).toEqual({ kind: "custom", frames: 15, from: { scale: 0.8, opacity: 0, x: -0.5 } });
  type("In rotation", "-90");
  type("In blur", "999"); // more than a blur can be
  expect(transitionOf(store)).toEqual({ kind: "custom", frames: 15, from: { scale: 0.8, opacity: 0, x: -0.5, rotation: -90, blur: 200 } });
  // A part put back to the clip's own is left out again.
  type("In scale", "100");
  type("In opacity", "100");
  expect(transitionOf(store)).toEqual({ kind: "custom", frames: 15, from: { x: -0.5, rotation: -90, blur: 200 } });
  // Each was one change, named as any transition change is.
  expect(store.getState().queue.every((edit) => edit.label === "transition")).toBe(true);
  expect(store.getState().queue).toHaveLength(6);
  // The way out has its own, named for where the clip ends.
  fireEvent.change(screen.getByLabelText("Transition out"), { target: { value: "custom" } });
  expect(screen.getByRole("group", { name: "Where it ends" }).textContent).toContain("Ends at");
  type("Out y", "150");
  expect(transitionOf(store, "transitionOut")).toEqual({ kind: "custom", frames: 15, from: { scale: 0.8, opacity: 0, y: 1.5 } });
  expect(transitionOf(store)).toEqual({ kind: "custom", frames: 15, from: { x: -0.5, rotation: -90, blur: 200 } });
});

it("every kind has an Ease menu: Default is the kind's own way, and a named ease is kept with the transition", () => {
  const store = open("c1");
  expect(screen.queryByLabelText("In ease")).toBeNull();
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "slide" } });
  expect(options("In ease")).toEqual(["Default", "Linear", "Ease in", "Ease out", "Ease in-out", "Custom curve"]);
  expect((screen.getByLabelText("In ease") as HTMLSelectElement).value).toBe("");
  fireEvent.change(screen.getByLabelText("In ease"), { target: { value: "ease_in_out" } });
  expect(transitionOf(store)).toEqual({ kind: "slide", frames: 15, direction: "left", ease: "ease_in_out" });
  // It goes with the transition to another kind.
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "fade" } });
  expect(transitionOf(store)).toEqual({ kind: "fade", frames: 15, ease: "ease_in_out" });
  expect((screen.getByLabelText("In ease") as HTMLSelectElement).value).toBe("ease_in_out");
  fireEvent.change(screen.getByLabelText("In ease"), { target: { value: "" } });
  expect(transitionOf(store)).toEqual({ kind: "fade", frames: 15 });
  for (const kind of ["crossfade", "zoom", "whip", "dip", "spin", "blur", "flash", "wipe", "iris", "push", "custom"]) {
    fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: kind } });
    expect(screen.getByLabelText("In ease"), kind).toBeTruthy();
  }
});

it("Custom curve gives the transition a curve to shape: a drag shows it as it goes and saves one change, and the arrow keys nudge it", () => {
  const store = open("c1");
  fireEvent.change(screen.getByLabelText("Transition out"), { target: { value: "zoom" } });
  expect(screen.queryByRole("group", { name: "Out ease curve" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Out ease"), { target: { value: "ease_in" } });
  fireEvent.change(screen.getByLabelText("Out ease"), { target: { value: "custom" } });
  // The curve takes the ease's place.
  expect(transitionOf(store, "transitionOut")).toEqual({ kind: "zoom", frames: 15, curve: [0.4, 0, 0.2, 1] });
  expect((screen.getByLabelText("Out ease") as HTMLSelectElement).value).toBe("custom");
  const svg = boxed(screen.getByRole("group", { name: "Out ease curve" }));
  const before = store.getState().queue.length;
  // A press near the first handle (40% across, at the bottom of the box) takes that one.
  fireEvent.pointerDown(svg, { button: 0, clientX: 80, clientY: 148, pointerId: 1 });
  fireEvent.pointerMove(svg, { clientX: 100, clientY: 100, pointerId: 1 });
  expect(store.getState().queue.length).toBe(before); // shown, not yet saved
  expect(transitionOf(store, "transitionOut")!.curve).toEqual([0.5, 0.5, 0.2, 1]);
  fireEvent.pointerUp(svg, { pointerId: 1 });
  expect(store.getState().queue.length).toBe(before + 1);
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "transition", ops: [{ patch: { transitionOut: { kind: "zoom", frames: 15, curve: [0.5, 0.5, 0.2, 1] } } }] });
  fireEvent.keyDown(screen.getByRole("slider", { name: "End handle" }), { key: "ArrowUp" });
  expect(transitionOf(store, "transitionOut")!.curve).toEqual([0.5, 0.5, 0.2, 1.02]);
  store.getState().undo();
  expect(transitionOf(store, "transitionOut")!.curve).toEqual([0.5, 0.5, 0.2, 1]);
  // A named ease takes the curve off again, and its drawing with it.
  fireEvent.change(screen.getByLabelText("Out ease"), { target: { value: "linear" } });
  expect(transitionOf(store, "transitionOut")).toEqual({ kind: "zoom", frames: 15, ease: "linear" });
  expect(screen.queryByRole("group", { name: "Out ease curve" })).toBeNull();
});

it("a Flash starts white with a color of its own, and a Spin turns clockwise unless told the other way", () => {
  const store = open("c1");
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "flash" } });
  expect(transitionOf(store)).toEqual({ kind: "flash", frames: 15, color: "#ffffff" });
  const hex = screen.getByLabelText("In color hex") as HTMLInputElement;
  expect(hex.value).toBe("#ffffff");
  fireEvent.change(hex, { target: { value: "#FFD9A0" } });
  fireEvent.keyDown(hex, { key: "Enter" });
  expect(transitionOf(store)).toEqual({ kind: "flash", frames: 15, color: "#ffd9a0" });
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "spin" } });
  expect(transitionOf(store)).toEqual({ kind: "spin", frames: 15 });
  expect(options("In direction")).toEqual(["Clockwise", "Counterclockwise"]);
  expect((screen.getByLabelText("In direction") as HTMLSelectElement).value).toBe("right");
  fireEvent.change(screen.getByLabelText("In direction"), { target: { value: "left" } });
  expect(transitionOf(store)).toEqual({ kind: "spin", frames: 15, direction: "left" });
  fireEvent.change(screen.getByLabelText("In direction"), { target: { value: "right" } });
  expect(transitionOf(store)).toEqual({ kind: "spin", frames: 15 });
  // A blur has only its length and its ease.
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "blur" } });
  expect(screen.queryByLabelText("In direction")).toBeNull();
  expect(screen.queryByLabelText("In color")).toBeNull();
});

it("a hold an agent set is shown as Hold, and a viewer can change none of a custom transition", () => {
  const doc = sampleDoc();
  doc.tracks[0].clips = doc.tracks[0].clips.map((c) =>
    c.id === "c1" ? ({ ...c, transitionIn: { kind: "custom", frames: 12, from: { x: 0.25 }, ease: "hold" }, transitionOut: { kind: "fade", frames: 9, curve: [0.4, 0, 0.2, 1] } } as Clip) : c,
  );
  const store = makeStore({ canEdit: false, doc });
  store.getState().select(["c1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  expect(options("In ease")).toContain("Hold");
  expect((screen.getByLabelText("In ease") as HTMLSelectElement).value).toBe("hold");
  expect((screen.getByLabelText("In x") as HTMLInputElement).value).toBe("25");
  for (const label of ["In ease", "In x", "In blur", "Out ease"]) expect((screen.getByLabelText(label) as HTMLInputElement).disabled, label).toBe(true);
  const svg = boxed(screen.getByRole("group", { name: "Out ease curve" }));
  fireEvent.pointerDown(svg, { button: 0, clientX: 80, clientY: 148, pointerId: 1 });
  fireEvent.pointerMove(svg, { clientX: 150, clientY: 60, pointerId: 1 });
  fireEvent.pointerUp(svg, { pointerId: 1 });
  expect(store.getState().gesture).toBeNull();
  expect(transitionOf(store, "transitionOut")).toEqual({ kind: "fade", frames: 9, curve: [0.4, 0, 0.2, 1] });
});

// The sample project with a nest of one video after c2 on the video track. extra: fields put on the nest.
function openNest(extra: Partial<NestClip> = {}) {
  const doc = sampleDoc();
  const nest: NestClip = {
    id: "n1", type: "nest", start: 60, duration: 30, in: 0, volume: 1, transform: { ...DEFAULT_TRANSFORM },
    tracks: [{ id: "nv", kind: "video", name: "Video 1", muted: false, hidden: false, locked: false, clips: [video("inner", 0, 30) as never] }],
    ...extra,
  };
  doc.tracks[0].clips = [...doc.tracks[0].clips, nest];
  const store = makeStore({ doc });
  store.getState().select(["n1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  return store;
}

it("a nest has Transitions, and a change to one is taken by the project, sent whole", () => {
  const store = openNest();
  expect(screen.getByRole("heading", { name: "Transitions" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Keyframes" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Transition in"), { target: { value: "spin" } });
  fireEvent.change(screen.getByLabelText("Transition out"), { target: { value: "dip" } });
  expect(store.getState().queue).toMatchObject([
    { label: "transition", ops: [{ op: "update_clip", clipId: "n1", patch: { transitionIn: { kind: "spin", frames: 15 } } }] },
    { label: "transition", ops: [{ op: "update_clip", clipId: "n1", patch: { transitionOut: { kind: "dip", frames: 15 } } }] },
  ]);
  expect(findClip(viewDoc(store.getState()), "n1")!.clip).toMatchObject({ transitionIn: { kind: "spin" }, transitionOut: { kind: "dip" } });
  // Nothing comes before a nest for it to take over from, so neither way-in-only kind is offered.
  expect(options("Transition in")).not.toContain("Crossfade");
  expect(options("Transition in")).not.toContain("Push");
});

it("a transition a menu does not offer, set by an agent, is shown as it is rather than as None", () => {
  openNest({ transitionIn: { kind: "crossfade", frames: 12 } });
  expect((screen.getByLabelText("Transition in") as HTMLSelectElement).value).toBe("crossfade");
  expect(options("Transition in")).toEqual(["None", "Fade", "Slide", "Zoom", "Whip", "Dip to color", "Spin", "Blur", "Flash", "Wipe", "Iris", "Custom", "Crossfade"]);
  expect(screen.getByLabelText("In length")).toBeTruthy();
});

it("a transition's Ease menu takes the whole row where half the row is too narrow for Custom curve, and sits beside the length where it is not", () => {
  const doc = sampleDoc();
  doc.tracks[0].clips = doc.tracks[0].clips.map((c) => (c.id === "c1" ? ({ ...c, transitionIn: { kind: "wipe", frames: 15, curve: [0.4, 0, 0.2, 1] } } as Clip) : c));
  const store = makeStore({ doc });
  store.getState().select(["c1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  const ease = screen.getByLabelText("In ease") as HTMLSelectElement;
  expect(ease.selectedOptions[0].textContent).toBe("Custom curve");
  // The field (the label's own box) and the grid it sits in, beside In length.
  const field = ease.closest("label")!.parentElement!;
  const grid = field.parentElement!;
  expect(grid.contains(screen.getByLabelText("In length"))).toBe(true);
  expect(grid.className).toMatch(/\bgrid-cols-2\b/);
  // The grid is measured as a container. In Edge with Geist, "Custom curve" needs 82.5 px; half of a grid narrower
  // than 16rem (a panel under 280 px, as at 240) leaves under 85 px beside the menu's arrow.
  expect(grid.className).toMatch(/@container/);
  expect(field.className).toMatch(/@max-\[16rem\]:col-span-2/);
});
