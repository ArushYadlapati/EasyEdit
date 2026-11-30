// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Inspector } from "@/components/editor/inspector";
import { MediaProvider } from "@/components/editor/media/media-context";
import { FILM_LOOKS, filmLookPatch } from "@/lib/color/film-looks";
import { MESSAGES } from "@/lib/editor/messages";
import { findClip } from "@/lib/editor/store";
import { LOOKS, RETIRED_LOOKS, lookPatch, type MediaClip, type TimelineDoc } from "@/lib/timeline";
import { makeStore, noticesOf, sampleDoc, video } from "../editor/fixtures";
import { act, fireEvent, render, screen, waitFor } from "../helpers/dom";
import { assetView, pretendMediaServices } from "../helpers/media-services";
import { openEverySection } from "../helpers/folds";

// These tests are about what the sections hold, so every section starts open.
beforeEach(openEverySection);

function show(opts: { doc?: TimelineDoc; canEdit?: boolean; select?: string[] } = {}) {
  const store = makeStore({ doc: opts.doc ?? sampleDoc(), canEdit: opts.canEdit ?? true });
  store.getState().select(opts.select ?? ["c1"]);
  render(
    <EditorProvider store={store}>
      <MediaProvider services={pretendMediaServices([assetView()])}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  const clip = () => findClip(store.getState().doc, "c1")!.clip as MediaClip;
  const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
  const type = (name: string, value: string) => {
    fireEvent.change(field(name), { target: { value } });
    fireEvent.blur(field(name));
  };
  return { store, clip, field, type, notices: noticesOf(store) };
}
const withClip = (change: (clip: MediaClip) => void) => {
  const d = sampleDoc();
  change(findClip(d, "c1")!.clip as MediaClip);
  return d;
};
// A square 200 px a side at the page's corner, which is what every drag below is measured against.
function boxed<T extends Element>(el: T): T {
  el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 200, width: 200, height: 200, x: 0, y: 0, toJSON: () => ({}) });
  return el;
}
const openGrade = () => fireEvent.click(screen.getByRole("button", { name: "Wheels, curves and LUT" }));
const cubeFile = (name: string, size = 2) => {
  let text = `LUT_3D_SIZE ${size}\n`;
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) text += `${b / (size - 1)} ${g / (size - 1)} ${r / (size - 1)}\n`;
  return new File([text], name, { type: "text/plain" });
};

const lookMenu = () => screen.getByLabelText("Look") as HTMLSelectElement;
const lookNames = () => [...lookMenu().options].map((o) => o.text);
const shownLook = () => lookMenu().options[lookMenu().selectedIndex].text;

it("picks a look from one menu above the numbers, with a strength only while a look is on", () => {
  const { clip, field, type } = show();
  expect(lookNames()).toEqual(["None", ...LOOKS.map((l) => l.label)]);
  expect(shownLook()).toBe("None");
  expect(screen.queryByLabelText("Look strength")).toBeNull();
  // A look sets the numbers, so it comes before them.
  expect(lookMenu().compareDocumentPosition(field("Brightness")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.change(lookMenu(), { target: { value: "drama" } });
  expect(clip().adjust).toMatchObject(lookPatch(LOOKS.find((l) => l.id === "drama")!));
  expect(shownLook()).toBe("Drama");
  expect(field("Look strength").value).toBe("100");
  type("Look strength", "50");
  expect(clip().adjust).toMatchObject(lookPatch(LOOKS.find((l) => l.id === "drama")!, 0.5));
  // Half a look is still that look.
  expect(shownLook()).toBe("Drama");
  expect(field("Look strength").value).toBe("50");
  // It stops at 1%, so the field never goes away under the hand dragging it: None takes a look off.
  type("Look strength", "0");
  expect(field("Look strength").value).toBe("1");
  fireEvent.change(lookMenu(), { target: { value: "none" } });
  expect(shownLook()).toBe("None");
  expect(screen.queryByLabelText("Look strength")).toBeNull();
});

it("says Custom while the colours are no look's, and only then", () => {
  const { clip, type } = show({ doc: withClip((c) => void (c.adjust = lookPatch(LOOKS.find((l) => l.id === "warm")!))) });
  expect(shownLook()).toBe("Warm");
  expect(lookNames()).not.toContain("Custom");
  type("Brightness", "10");
  expect(clip().adjust).toMatchObject({ brightness: 0.1, temperature: 0.35 });
  expect(lookMenu().value).toBe("custom");
  expect(shownLook()).toBe("Custom");
  expect(screen.queryByLabelText("Look strength")).toBeNull();
  // A look picked from there goes on whole, and Custom goes away.
  fireEvent.change(lookMenu(), { target: { value: "cool" } });
  expect(clip().adjust).toMatchObject({ brightness: 0, temperature: -0.35 });
  expect(shownLook()).toBe("Cool");
  expect(lookNames()).not.toContain("Custom");
});

it("a clip given a look the editor took out keeps its colours and shows them as Custom", () => {
  const golden = RETIRED_LOOKS.find((l) => l.id === "golden")!;
  const { clip, field } = show({ doc: withClip((c) => void (c.adjust = lookPatch(golden))) });
  expect(shownLook()).toBe("Custom");
  expect(lookNames()).not.toContain("Golden");
  expect(field("Warmth").value).toBe("50");
  expect(clip().adjust).toMatchObject(lookPatch(golden));
});

it("a viewer sees the look but cannot change it", () => {
  show({ canEdit: false, doc: withClip((c) => void (c.adjust = lookPatch(LOOKS.find((l) => l.id === "sepia")!))) });
  expect(shownLook()).toBe("Sepia");
  expect(lookMenu().disabled).toBe(true);
  expect(lookMenu().hasAttribute("data-edit-control")).toBe(true);
});

it("sets each stylised effect and takes them all off without touching the colours", () => {
  const { store, clip, field, type } = show({ doc: withClip((c) => void (c.adjust = { brightness: 0.2 })) });
  expect(screen.getByRole("heading", { name: "Stylize" })).toBeTruthy();
  const reset = screen.getByRole("button", { name: "Reset effects" }) as HTMLButtonElement;
  expect(reset.disabled).toBe(true);
  expect((["Sharpen", "Film grain", "Pixelate", "Glow", "Zoom blur", "Directional blur"] as const).map((name) => field(name).value)).toEqual(["0", "0", "0", "0", "0", "0"]);
  fireEvent.click(screen.getByRole("button", { name: "More effects" }));
  expect((["Color split", "Glitch", "VHS"] as const).map((name) => field(name).value)).toEqual(["0", "0", "0"]);
  type("Film grain", "40");
  type("Pixelate", "16");
  type("VHS", "30");
  expect(clip().adjust).toMatchObject({ grain: 0.4, pixelate: 16, vhs: 0.3, brightness: 0.2 });
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "effect change" });
  fireEvent.click(reset);
  expect(clip().adjust).toMatchObject({ grain: 0, pixelate: 0, vhs: 0, brightness: 0.2 });
  expect((screen.getByRole("button", { name: "Reset color" }) as HTMLButtonElement).disabled).toBe(false);
});

it("keeps Color split, Glitch and VHS folded under More effects until asked for", () => {
  show();
  const more = screen.getByRole("button", { name: "More effects" });
  expect(more.getAttribute("aria-expanded")).toBe("false");
  expect(["Color split", "Glitch", "VHS"].map((name) => screen.queryByLabelText(name))).toEqual([null, null, null]);
  fireEvent.click(more);
  expect(more.getAttribute("aria-expanded")).toBe("true");
  expect(more.textContent).toBe("Hide more effects");
  expect(screen.getByLabelText("Glitch")).toBeTruthy();
  fireEvent.click(more);
  expect(screen.queryByLabelText("Glitch")).toBeNull();
});

it("opens More effects by itself while the clip has one of them on", () => {
  const { field } = show({ doc: withClip((c) => void (c.adjust = { glitch: 0.2 })) });
  expect(screen.getByRole("button", { name: "Hide more effects" }).getAttribute("aria-expanded")).toBe("true");
  expect(field("Glitch").value).toBe("20");
});

it("opens More effects by itself while one of them has keyframes, even at 0", () => {
  show({ doc: withClip((c) => void (c.keyframes = { split: [{ at: 0, value: 0 }, { at: 20, value: 0.6 }] })) });
  expect(screen.getByRole("button", { name: "Hide more effects" }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByLabelText("Color split")).toBeTruthy();
});

it("Glow, Zoom blur and Directional blur sit with the everyday effects, not under More effects", () => {
  const { store, clip, field, type } = show();
  expect(screen.getByRole("button", { name: "More effects" }).getAttribute("aria-expanded")).toBe("false");
  expect((["Glow", "Zoom blur", "Directional blur"] as const).map((name) => field(name).value)).toEqual(["0", "0", "0"]);
  type("Glow", "60");
  type("Zoom blur", "20");
  type("Directional blur", "80");
  expect(clip().adjust).toEqual({ glow: 0.6, zoomBlur: 0.2, dirBlur: 80 });
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "effect change", ops: [{ op: "update_clip", clipId: "c1", patch: { adjust: { dirBlur: 80 } } }] });
  // Each stays in its range: a glow and a zoom blur stop at 100%, a blur along a line at 400 pixels.
  type("Glow", "150");
  type("Directional blur", "900");
  expect(clip().adjust).toMatchObject({ glow: 1, dirBlur: 400 });
  expect((screen.getByRole("button", { name: "More effects" }) as HTMLButtonElement).getAttribute("aria-expanded")).toBe("false");
});

it("shows a glow's Spread and Threshold only while the glow is on, and keeps what they were set to", () => {
  const { clip, field, type } = show();
  expect([screen.queryByLabelText("Spread"), screen.queryByLabelText("Threshold")]).toEqual([null, null]);
  type("Glow", "50");
  expect([field("Spread").value, field("Threshold").value]).toEqual(["0", "0"]);
  expect(screen.getByText(/how bright a part must be to glow/)).toBeTruthy();
  type("Spread", "40");
  type("Threshold", "70");
  expect(clip().adjust).toEqual({ glow: 0.5, glowSpread: 0.4, glowThreshold: 0.7 });
  type("Glow", "0");
  expect([screen.queryByLabelText("Spread"), screen.queryByLabelText("Threshold")]).toEqual([null, null]);
  expect(screen.queryByText(/how bright a part must be to glow/)).toBeNull();
  expect(clip().adjust).toEqual({ glow: 0, glowSpread: 0.4, glowThreshold: 0.7 });
  // The glow comes back the shape it was.
  type("Glow", "30");
  expect([field("Spread").value, field("Threshold").value]).toEqual(["40", "70"]);
});

it("shows a directional blur's Direction only while the blur is on, in degrees either way round", () => {
  const { clip, field, type } = show();
  expect(screen.queryByLabelText("Direction")).toBeNull();
  type("Directional blur", "40");
  expect(field("Direction").value).toBe("0");
  type("Direction", "-45");
  expect(clip().adjust).toEqual({ dirBlur: 40, dirBlurAngle: -45 });
  type("Direction", "270");
  expect(clip().adjust!.dirBlurAngle).toBe(180);
  type("Directional blur", "0");
  expect(screen.queryByLabelText("Direction")).toBeNull();
});

it("a clip that already glows or is blurred opens with the numbers that shape it showing, keyed ones too", () => {
  const first = show({ doc: withClip((c) => void (c.adjust = { glow: 0.4, glowSpread: 0.25, dirBlur: 12, dirBlurAngle: 90 })) });
  expect([first.field("Spread").value, first.field("Threshold").value, first.field("Direction").value]).toEqual(["25", "0", "90"]);
  first.store.getState().select([]);
  // A glow keyed up from nothing is 0 at its first frame, and its Spread is there to set all the same.
  const keyed = show({ doc: withClip((c) => void (c.keyframes = { glow: [{ at: 0, value: 0 }, { at: 20, value: 1 }], dirBlurAngle: [{ at: 0, value: 0 }, { at: 20, value: 90 }] })) });
  expect(keyed.field("Glow").value).toBe("0");
  expect(screen.getAllByLabelText("Spread").length).toBeGreaterThan(0);
  expect(screen.getAllByLabelText("Direction").length).toBeGreaterThan(0);
});

it("the glow and the blurs each have a keyframe diamond, and Reset effects takes them off with the numbers that shape them", () => {
  const { clip, type } = show({ doc: withClip((c) => void (c.adjust = { brightness: 0.2, glow: 0.5, glowSpread: 0.4, glowThreshold: 0.7, dirBlur: 30, dirBlurAngle: 45, zoomBlur: 0.1 })) });
  for (const name of ["Glow", "Glow spread", "Glow threshold", "Directional blur", "Blur direction", "Zoom blur"]) expect(screen.getByRole("button", { name: `Add ${name} keyframe` })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add Glow spread keyframe" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Zoom blur keyframe" }));
  expect(clip().keyframes).toEqual({ glowSpread: [{ at: 0, value: 0.4 }], zoomBlur: [{ at: 0, value: 0.1 }] });
  type("Threshold", "50");
  fireEvent.click(screen.getByRole("button", { name: "Reset effects" }));
  expect(clip().adjust).toMatchObject({ brightness: 0.2, glow: 0, glowSpread: 0, glowThreshold: 0, dirBlur: 0, dirBlurAngle: 0, zoomBlur: 0 });
  expect(clip().keyframes).toEqual({ glowSpread: [], zoomBlur: [] });
  expect([screen.queryByLabelText("Spread"), screen.queryByLabelText("Direction")]).toEqual([null, null]);
});

it("Reset effects stays off for a picture with only a number that shapes an effect set", () => {
  show({ doc: withClip((c) => void (c.adjust = { glowSpread: 0.5, glowThreshold: 0.7, dirBlurAngle: 30 })) });
  expect((screen.getByRole("button", { name: "Reset effects" }) as HTMLButtonElement).disabled).toBe(true);
  expect([screen.queryByLabelText("Spread"), screen.queryByLabelText("Threshold"), screen.queryByLabelText("Direction")]).toEqual([null, null, null]);
});

it("keeps the grade folded away until asked for, and open for a picture that has one", () => {
  show();
  expect(screen.queryByRole("slider", { name: "Shadows color" })).toBeNull();
  openGrade();
  expect(["Shadows color", "Midtones color", "Highlights color"].map((name) => screen.getByRole("slider", { name }).getAttribute("aria-valuetext"))).toEqual(["No push", "No push", "No push"]);
  fireEvent.click(screen.getByRole("button", { name: "Hide wheels, curves and LUT" }));
  expect(screen.queryByRole("slider", { name: "Shadows color" })).toBeNull();
});

it("opens the grade by itself for a graded picture", () => {
  show({ doc: withClip((c) => void (c.grade = { gain: { x: 0, y: 0, level: 0.2 } })) });
  expect(screen.getByRole("slider", { name: "Highlights color" })).toBeTruthy();
  expect((screen.getByLabelText("Highlights") as HTMLInputElement).value).toBe("20");
});

it("dragging a wheel's puck shows each place and saves one change when let go", () => {
  const { store, clip } = show();
  openGrade();
  const pad = boxed(screen.getByRole("slider", { name: "Midtones color" }));
  const before = store.getState().queue.length;
  fireEvent.pointerDown(pad, { button: 0, clientX: 150, clientY: 100, pointerId: 1 });
  // Shown, not yet saved.
  expect(clip().grade).toBeUndefined();
  expect(pad.querySelector("[data-puck]")!.getAttribute("style")).toContain("left: 75%");
  fireEvent.pointerMove(pad, { clientX: 100, clientY: 40, pointerId: 1 });
  fireEvent.pointerUp(pad, { pointerId: 1 });
  expect(clip().grade).toEqual({ gamma: { x: 0, y: 0.6, level: 0 } });
  expect(store.getState().queue.length).toBe(before + 1);
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "color grade" });
  expect(pad.getAttribute("aria-valuenow")).toBe("60");
  // A drag past the rim stays on it; a double click goes back to the middle.
  fireEvent.pointerDown(pad, { button: 0, clientX: 500, clientY: 100, pointerId: 2 });
  fireEvent.pointerUp(pad, { pointerId: 2 });
  expect(clip().grade!.gamma).toEqual({ x: 1, y: 0, level: 0 });
  fireEvent.doubleClick(pad);
  expect(clip().grade!.gamma).toEqual({ x: 0, y: 0, level: 0 });
  store.getState().undo();
  expect(clip().grade!.gamma).toEqual({ x: 1, y: 0, level: 0 });
});

it("the arrow keys nudge a puck, and its brightness is a number beside it", () => {
  const { clip, type } = show();
  openGrade();
  const pad = screen.getByRole("slider", { name: "Shadows color" });
  fireEvent.keyDown(pad, { key: "ArrowRight" });
  expect(clip().grade!.lift).toEqual({ x: 0.05, y: 0, level: 0 });
  fireEvent.keyDown(pad, { key: "ArrowUp", shiftKey: true });
  expect(clip().grade!.lift).toEqual({ x: 0.05, y: 0.2, level: 0 });
  type("Shadows", "-25");
  expect(clip().grade!.lift).toEqual({ x: 0.05, y: 0.2, level: -0.25 });
  fireEvent.keyDown(pad, { key: "Delete" });
  expect(clip().grade!.lift).toEqual({ x: 0, y: 0, level: -0.25 });
});

it("a press on the curve adds a point and drags it; a double click takes it out", () => {
  const { store, clip } = show();
  openGrade();
  const svg = boxed(screen.getByRole("group", { name: "All curve" }));
  expect(svg.querySelectorAll("[data-point]").length).toBe(2);
  const before = store.getState().queue.length;
  fireEvent.pointerDown(svg, { button: 0, clientX: 100, clientY: 60, pointerId: 1 });
  expect(svg.querySelectorAll("[data-point]").length).toBe(3);
  fireEvent.pointerMove(svg, { clientX: 80, clientY: 40, pointerId: 1 });
  fireEvent.pointerUp(svg, { pointerId: 1 });
  expect(clip().grade).toEqual({ curve: [{ x: 0, y: 0 }, { x: 0.4, y: 0.8 }, { x: 1, y: 1 }] });
  expect(store.getState().queue.length).toBe(before + 1);
  // A press on the point drags that one: no fourth point.
  fireEvent.pointerDown(svg, { button: 0, clientX: 82, clientY: 42, pointerId: 2 });
  fireEvent.pointerMove(svg, { clientX: 60, clientY: 100, pointerId: 2 });
  fireEvent.pointerUp(svg, { pointerId: 2 });
  expect(clip().grade!.curve).toEqual([{ x: 0, y: 0 }, { x: 0.3, y: 0.5 }, { x: 1, y: 1 }]);
  fireEvent.doubleClick(svg, { clientX: 60, clientY: 100 });
  expect(clip().grade!.curve).toEqual([]);
  expect((screen.getByRole("button", { name: "Reset curve" }) as HTMLButtonElement).disabled).toBe(true);
});

it("each colour has a curve of its own, moved with the keys and reset alone", () => {
  const { clip } = show();
  openGrade();
  fireEvent.click(screen.getByRole("radio", { name: "Red" }));
  const svg = boxed(screen.getByRole("group", { name: "Red curve" }));
  fireEvent.pointerDown(svg, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
  fireEvent.pointerUp(svg, { pointerId: 1 });
  expect(clip().grade!.curveR).toEqual([{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }]);
  const middle = screen.getByRole("slider", { name: "Point 2 of 3" });
  fireEvent.keyDown(middle, { key: "ArrowUp", shiftKey: true });
  expect(clip().grade!.curveR![1]).toEqual({ x: 0.5, y: 0.6 });
  expect(clip().grade!.curve).toBeUndefined();
  fireEvent.click(screen.getByRole("button", { name: "Reset curve" }));
  expect(clip().grade!.curveR).toEqual([]);
  fireEvent.keyDown(screen.getByRole("slider", { name: "Point 1 of 2" }), { key: "Delete" });
  expect(clip().grade!.curveR).toEqual([]); // a curve keeps its two ends
});

it("reads a .cube file into the project and onto the clip, with a strength and a way out", async () => {
  const { store, clip, field, type } = show();
  openGrade();
  expect(screen.queryByLabelText("LUT strength")).toBeNull();
  fireEvent.change(screen.getByLabelText("LUT file"), { target: { files: [cubeFile("Teal and Orange.cube")] } });
  await waitFor(() => expect(store.getState().doc.luts?.length).toBe(1));
  const [lut] = store.getState().doc.luts!;
  expect(lut).toMatchObject({ name: "Teal and Orange", size: 2 });
  expect(clip().grade).toEqual({ lut: lut.id });
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "import LUT" });
  expect((screen.getByLabelText("LUT") as HTMLSelectElement).value).toBe(lut.id);
  expect(field("LUT strength").value).toBe("100");
  type("LUT strength", "60");
  expect(clip().grade!.lutAmount).toBe(0.6);
  fireEvent.change(screen.getByLabelText("LUT"), { target: { value: "" } });
  expect(clip().grade!.lut).toBeNull();
  expect(store.getState().doc.luts?.length).toBe(1); // still the project's
  fireEvent.change(screen.getByLabelText("LUT"), { target: { value: lut.id } });
  fireEvent.click(screen.getByRole("button", { name: "Remove from project" }));
  expect(store.getState().doc.luts).toBeUndefined();
  expect(clip().grade!.lut).toBeNull();
  store.getState().undo();
  expect(store.getState().doc.luts?.[0].id).toBe(lut.id);
  expect(clip().grade!.lut).toBe(lut.id);
});

it("says what is wrong with a file that is not a table, and changes nothing", async () => {
  const { store, notices } = show();
  openGrade();
  fireEvent.change(screen.getByLabelText("LUT file"), { target: { files: [new File(["just some words"], "notes.cube")] } });
  await waitFor(() => expect(notices).toContain("That file has no look-up table in it."));
  expect(store.getState().doc.luts).toBeUndefined();
  expect(MESSAGES.lutsFull.length).toBeGreaterThan(20);
});

it("Reset color takes the colours and the whole grade off, and leaves the effects", () => {
  const { clip } = show({ doc: withClip((c) => {
    c.adjust = { saturation: 0.5, blur: 3, grain: 0.3 };
    c.grade = { lift: { x: 0.2, y: 0, level: 0 }, curve: [{ x: 0, y: 0.1 }, { x: 1, y: 1 }], colors: { blue: { hue: -20, saturation: 0.3 } }, lut: "gone", lutAmount: 0.5 };
  }) });
  fireEvent.click(screen.getByRole("button", { name: "Reset color" }));
  expect(clip().adjust).toMatchObject({ saturation: 0, blur: 0, grain: 0.3 });
  expect(clip().grade).toEqual({ lift: { x: 0, y: 0, level: 0 }, gamma: { x: 0, y: 0, level: 0 }, gain: { x: 0, y: 0, level: 0 }, curve: [], curveR: [], curveG: [], curveB: [], colors: {}, lut: null, lutAmount: 1 });
  expect((screen.getByRole("button", { name: "Reset color" }) as HTMLButtonElement).disabled).toBe(true);
});

it("a picture with only a colour of its own changed counts as graded: the grade opens, and Reset color takes it off", () => {
  const { clip } = show({ doc: withClip((c) => void (c.grade = { colors: { green: { saturation: -0.4 } } })) });
  expect(screen.getByRole("slider", { name: "Shadows color" })).toBeTruthy();
  const reset = screen.getByRole("button", { name: "Reset color" }) as HTMLButtonElement;
  expect(reset.disabled).toBe(false);
  fireEvent.click(reset);
  expect(clip().grade?.colors).toEqual({});
  expect(reset.disabled).toBe(true);
});

const filmMenu = () => screen.getByLabelText("Film look") as HTMLSelectElement;
const shownFilmLook = () => filmMenu().options[filmMenu().selectedIndex].text;
const bandNames = () => screen.getAllByRole("radio").filter((radio) => radio.closest('[aria-label="Color to change"]')).map((radio) => radio.getAttribute("aria-label"));
const band = (name: string) => screen.getByRole("radio", { name }) as HTMLButtonElement;

it("offers the film looks in one menu at the top of the grade, and one puts on its whole grade as one change", () => {
  const { store, clip } = show();
  openGrade();
  expect([...filmMenu().options].map((o) => o.text)).toEqual(["None", ...FILM_LOOKS.map((l) => l.label)]);
  expect(shownFilmLook()).toBe("None");
  const before = store.getState().queue.length;
  fireEvent.change(filmMenu(), { target: { value: "teal_orange" } });
  const look = FILM_LOOKS.find((l) => l.id === "teal_orange")!;
  expect(store.getState().queue.length).toBe(before + 1);
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "film look", ops: [{ op: "update_clip", clipId: "c1", patch: filmLookPatch(look) }] });
  expect(clip().grade).toEqual(filmLookPatch(look).grade);
  expect(shownFilmLook()).toBe("Teal and orange");
  // What the look does is said under the menu, and its parts show in the controls below it.
  expect(screen.getByText(look.about)).toBeTruthy();
  expect(screen.getByRole("slider", { name: "Shadows color" }).getAttribute("aria-valuetext")).not.toBe("No push");
  // One undo takes the whole look off again.
  act(() => store.getState().undo());
  expect(shownFilmLook()).toBe("None");
  expect(screen.queryByText(look.about)).toBeNull();
});

it("says Custom while the grade is no film look's, and None takes any grade off but keeps the table", () => {
  const { clip, type } = show({ doc: withClip((c) => void (c.grade = { ...filmLookPatch(FILM_LOOKS[2]).grade, lut: "gone", lutAmount: 0.5 })) });
  // The look's own grade with the picture's numbers not the look's: no look's.
  expect(shownFilmLook()).toBe("Custom");
  fireEvent.change(filmMenu(), { target: { value: FILM_LOOKS[2].id } });
  expect(shownFilmLook()).toBe(FILM_LOOKS[2].label);
  expect([...filmMenu().options].map((o) => o.text)).not.toContain("Custom");
  expect(clip().grade).toMatchObject({ lut: "gone", lutAmount: 0.5 });
  // A wheel's brightness changed by hand: no look's again.
  type("Highlights", "30");
  expect(shownFilmLook()).toBe("Custom");
  fireEvent.change(filmMenu(), { target: { value: "none" } });
  expect(shownFilmLook()).toBe("None");
  expect(clip().grade).toMatchObject({ gain: { x: 0, y: 0, level: 0 }, curve: [], colors: {}, lut: "gone", lutAmount: 0.5 });
  // The film print's grain is still the look's, and goes with it.
  expect(clip().adjust).toEqual({ grain: 0 });
});

it("a film look sets only its own numbers, and None takes them off again, while the picture's own stay", () => {
  const { clip, type } = show();
  type("Brightness", "20");
  openGrade();
  fireEvent.change(filmMenu(), { target: { value: "warm_film" } });
  expect(clip().adjust).toEqual({ brightness: 0.2, grain: 0.1, glow: 0.15, glowSpread: 0.5, glowThreshold: 0.7 });
  fireEvent.change(filmMenu(), { target: { value: "teal_orange" } });
  expect(clip().adjust).toEqual({ brightness: 0.2, grain: 0, glow: 0, glowSpread: 0, glowThreshold: 0 });
  fireEvent.change(filmMenu(), { target: { value: "bleach_bypass" } });
  fireEvent.change(filmMenu(), { target: { value: "none" } });
  expect(shownFilmLook()).toBe("None");
  expect(clip().adjust).toEqual({ brightness: 0.2, saturation: 0, grain: 0, glow: 0, glowSpread: 0, glowThreshold: 0 });
});

it("Colors is a row of the eight colours and three numbers for the chosen one", () => {
  const { store, clip, field, type } = show();
  openGrade();
  expect(bandNames()).toEqual(["Reds", "Oranges", "Yellows", "Greens", "Aquas", "Blues", "Purples", "Magentas"]);
  expect(band("Reds").getAttribute("aria-checked")).toBe("true");
  expect(["Reds hue", "Reds saturation", "Reds brightness"].map((name) => field(name).value)).toEqual(["0", "0", "0"]);
  fireEvent.click(band("Blues"));
  expect(band("Blues").getAttribute("aria-checked")).toBe("true");
  expect(band("Reds").getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByLabelText("Reds hue")).toBeNull();
  expect(screen.getByText("Changes the blues of the picture and the colors near them. Grays stay as they are.")).toBeTruthy();
  const before = store.getState().queue.length;
  type("Blues hue", "-20");
  expect(clip().grade).toEqual({ colors: { blue: { hue: -20 } } });
  expect(store.getState().queue.length).toBe(before + 1);
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "color grade", ops: [{ op: "update_clip", clipId: "c1", patch: { grade: { colors: { blue: { hue: -20 } } } } }] });
  type("Blues saturation", "30");
  type("Blues brightness", "-25");
  expect(clip().grade!.colors).toEqual({ blue: { hue: -20, saturation: 0.3, lightness: -0.25 } });
  expect(["Blues hue", "Blues saturation", "Blues brightness"].map((name) => field(name).value)).toEqual(["-20", "30", "-25"]);
  // Another colour's numbers are its own, and what was set stays.
  fireEvent.click(band("Oranges"));
  expect(field("Oranges saturation").value).toBe("0");
  type("Oranges saturation", "15");
  expect(clip().grade!.colors).toEqual({ orange: { saturation: 0.15 }, blue: { hue: -20, saturation: 0.3, lightness: -0.25 } });
  // A colour that is changed is marked in the row.
  expect(["Reds", "Oranges", "Blues"].map((name) => band(name).dataset.changed)).toEqual([undefined, "true", "true"]);
  expect(document.getElementById(band("Blues").getAttribute("aria-describedby")!)!.textContent).toBe("Changed");
  expect(band("Reds").getAttribute("aria-describedby")).toBeNull();
  // One undo is one number.
  act(() => store.getState().undo());
  expect(clip().grade!.colors).toEqual({ blue: { hue: -20, saturation: 0.3, lightness: -0.25 } });
});

it("a colour's number shows as it is typed and is saved once; picking another colour mid-typing saves it to its own", () => {
  const { store, clip, field } = show();
  openGrade();
  fireEvent.click(band("Greens"));
  const before = store.getState().queue.length;
  fireEvent.change(field("Greens saturation"), { target: { value: "-4" } });
  fireEvent.change(field("Greens saturation"), { target: { value: "-40" } });
  // Shown in the preview, not yet saved.
  expect(clip().grade).toBeUndefined();
  expect(store.getState().gesture?.ops).toMatchObject([{ op: "update_clip", clipId: "c1", patch: { grade: { colors: { green: { saturation: -0.4 } } } } }]);
  expect(band("Greens").dataset.changed).toBe("true");
  fireEvent.click(band("Blues"));
  expect(clip().grade).toEqual({ colors: { green: { saturation: -0.4 } } });
  expect(store.getState().queue.length).toBe(before + 1);
  expect(store.getState().gesture).toBeNull();
  expect(field("Blues saturation").value).toBe("0");
  // Something that is not a number is dropped and said, and nothing changes.
  fireEvent.change(field("Blues hue"), { target: { value: "1e1" } });
  fireEvent.blur(field("Blues hue"));
  expect(clip().grade).toEqual({ colors: { green: { saturation: -0.4 } } });
  expect(store.getState().queue.length).toBe(before + 1);
  // Escape puts a typed number back.
  fireEvent.change(field("Blues hue"), { target: { value: "25" } });
  fireEvent.keyDown(field("Blues hue"), { key: "Escape" });
  expect(store.getState().gesture).toBeNull();
  expect(field("Blues hue").value).toBe("0");
  // The up arrow steps a degree and saves at once.
  fireEvent.keyDown(field("Blues hue"), { key: "ArrowUp" });
  expect(clip().grade!.colors).toEqual({ green: { saturation: -0.4 }, blue: { hue: 1 } });
});

it("a colour's numbers stay in range, and its own reset takes that colour alone back", () => {
  const { clip, type } = show({ doc: withClip((c) => void (c.grade = { colors: { green: { saturation: -0.4 }, blue: { hue: -20 } } })) });
  // The row opens on the first colour that is changed.
  expect(band("Greens").getAttribute("aria-checked")).toBe("true");
  type("Greens hue", "400");
  expect(clip().grade!.colors!.green).toEqual({ hue: 60, saturation: -0.4 });
  type("Greens brightness", "-900");
  expect(clip().grade!.colors!.green).toEqual({ hue: 60, saturation: -0.4, lightness: -1 });
  const reset = screen.getByRole("button", { name: "Reset greens" }) as HTMLButtonElement;
  expect(reset.disabled).toBe(false);
  fireEvent.click(reset);
  expect(clip().grade!.colors).toEqual({ blue: { hue: -20 } });
  expect((screen.getByRole("button", { name: "Reset greens" }) as HTMLButtonElement).disabled).toBe(true);
  // The arrow keys move along the row, round its ends.
  fireEvent.keyDown(band("Greens"), { key: "ArrowRight" });
  expect(band("Aquas").getAttribute("aria-checked")).toBe("true");
  fireEvent.keyDown(band("Aquas"), { key: "ArrowLeft" });
  fireEvent.keyDown(band("Greens"), { key: "ArrowLeft" });
  fireEvent.keyDown(band("Yellows"), { key: "ArrowLeft" });
  fireEvent.keyDown(band("Oranges"), { key: "ArrowLeft" });
  fireEvent.keyDown(band("Reds"), { key: "ArrowLeft" });
  expect(band("Magentas").getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("button", { name: "Reset magentas" })).toBeTruthy();
});

it("a viewer sees the film look and the colours but can change neither", () => {
  const doc = withClip((c) => Object.assign(c, filmLookPatch(FILM_LOOKS[0])));
  const { store, clip } = show({ canEdit: false, doc });
  expect(shownFilmLook()).toBe(FILM_LOOKS[0].label);
  expect(filmMenu().disabled).toBe(true);
  // Which colour's numbers show can still be picked: that changes nothing.
  fireEvent.click(band("Blues"));
  expect(band("Blues").getAttribute("aria-checked")).toBe("true");
  const hue = screen.getByLabelText("Blues hue") as HTMLInputElement;
  expect(hue.value).toBe("-22");
  expect(hue.disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Reset blues" }) as HTMLButtonElement).disabled).toBe(true);
  expect(clip().grade).toEqual(filmLookPatch(FILM_LOOKS[0]).grade);
  expect(store.getState().gesture).toBeNull();
});

it("a viewer sees the grade but can change none of it", () => {
  const { store, clip } = show({ canEdit: false, doc: withClip((c) => void (c.grade = { gain: { x: 0.3, y: 0, level: 0 } })) });
  const pad = boxed(screen.getByRole("slider", { name: "Highlights color" }));
  fireEvent.pointerDown(pad, { button: 0, clientX: 20, clientY: 20, pointerId: 1 });
  fireEvent.pointerUp(pad, { pointerId: 1 });
  fireEvent.keyDown(pad, { key: "ArrowLeft" });
  const svg = boxed(screen.getByRole("group", { name: "All curve" }));
  fireEvent.pointerDown(svg, { button: 0, clientX: 100, clientY: 60, pointerId: 1 });
  fireEvent.pointerUp(svg, { pointerId: 1 });
  expect(clip().grade).toEqual({ gain: { x: 0.3, y: 0, level: 0 } });
  expect(store.getState().gesture).toBeNull();
  expect((screen.getByRole("button", { name: "Import .cube" }) as HTMLButtonElement).disabled).toBe(true);
});

it("every colour and effect has a keyframe diamond: a keyed one is typed at the playhead, and Reset clears its keyframes", () => {
  const { store, clip, field, type } = show();
  const start = clip().start;
  const seek = (frame: number) => act(() => store.getState().seek(frame));
  seek(start + 4);
  fireEvent.click(screen.getByRole("button", { name: "More effects" }));
  for (const name of ["Brightness", "Warmth", "Blur", "Film grain", "VHS"]) expect(screen.getByRole("button", { name: `Add ${name} keyframe` })).toBeTruthy();
  type("Film grain", "20");
  fireEvent.click(screen.getByRole("button", { name: "Add Film grain keyframe" }));
  expect(clip().keyframes).toEqual({ grain: [{ at: 4, value: 0.2 }] });
  expect(screen.getByRole("button", { name: "Remove Film grain keyframe" })).toBeTruthy();
  seek(start + 10);
  type("Film grain", "80");
  expect(clip().keyframes!.grain).toEqual([{ at: 4, value: 0.2 }, { at: 10, value: 0.8 }]);
  seek(start + 7);
  expect(field("Film grain").value).toBe("50");
  fireEvent.click(screen.getByRole("button", { name: "Reset effects" }));
  expect(clip().keyframes!.grain).toEqual([]);
  expect(clip().adjust!.grain).toBe(0);
  expect(field("Film grain").value).toBe("0");
});

it("an adjustment layer shows its amount, the colours, the effects and its timing, and nothing a picture alone has", () => {
  const d = sampleDoc();
  d.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [{ id: "adj", type: "adjustment", start: 0, duration: 60, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fit: "cover" } }] });
  const { store, field, type } = show({ doc: d, select: ["adj"] });
  const layer = () => findClip(store.getState().doc, "adj")!.clip as { adjust?: Record<string, number>; transform: { opacity: number } };
  expect(screen.getByRole("heading", { name: "Adjustment layer" })).toBeTruthy();
  expect(["Color", "Stylize", "Timing"].map((name) => !!screen.queryByRole("heading", { name }))).toEqual([true, true, true]);
  expect(["Blend", "Position", "Crop", "Sound", "Speed"].map((name) => !!screen.queryByRole("heading", { name }))).toEqual([false, false, false, false, false]);
  expect([screen.queryByLabelText("Corner rounding"), screen.queryByRole("switch", { name: "Green screen" })]).toEqual([null, null]);
  expect(field("Amount").value).toBe("100");
  type("Amount", "40");
  expect(layer().transform.opacity).toBe(0.4);
  expect(screen.getByRole("button", { name: "Add Opacity keyframe" })).toBeTruthy();
  fireEvent.change(lookMenu(), { target: { value: "vintage" } });
  expect(layer().adjust).toMatchObject({ temperature: 0.3, vignette: 0.45 });
  fireEvent.click(screen.getByRole("button", { name: "More effects" }));
  type("VHS", "50");
  expect(layer().adjust).toMatchObject({ vhs: 0.5 });
  openGrade();
  expect(screen.getByRole("slider", { name: "Shadows color" })).toBeTruthy();
});

it("a mask is off until switched on, then shows its shape, place, size, soft edge and Invert", () => {
  const { clip, field, type } = show();
  expect(screen.getByRole("heading", { name: "Mask" })).toBeTruthy();
  expect(screen.queryByLabelText("Mask width")).toBeNull();
  fireEvent.click(screen.getByRole("switch", { name: "Show only part of the picture" }));
  expect(clip().mask).toEqual({ shape: "ellipse", x: 0.5, y: 0.5, width: 0.6, height: 0.6, feather: 0.1 });
  expect([field("Mask X").value, field("Mask width").value, field("Soft edge").value]).toEqual(["50", "60", "10"]);
  fireEvent.click(screen.getByRole("radio", { name: "Rectangle" }));
  type("Mask width", "30");
  fireEvent.click(screen.getByRole("switch", { name: "Invert" }));
  expect(clip().mask).toEqual({ shape: "rect", x: 0.5, y: 0.5, width: 0.3, height: 0.6, feather: 0.1, invert: true });
  fireEvent.click(screen.getByRole("switch", { name: "Show only part of the picture" }));
  expect(clip().mask).toBeNull();
  expect(screen.queryByLabelText("Mask width")).toBeNull();
});

it("scopes are counted only while shown, and name which one is on", () => {
  show();
  expect(screen.queryByRole("img", { name: /of the frame in the preview/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Scopes" }));
  expect(screen.getByRole("img", { name: "Histogram of the frame in the preview" })).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "Vectorscope" }));
  expect(screen.getByRole("img", { name: "Vectorscope of the frame in the preview" })).toBeTruthy();
  expect(screen.getByText(/grey is the middle/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Hide scopes" }));
  expect(screen.queryByRole("img", { name: /of the frame in the preview/ })).toBeNull();
});

it("a speed ramp is picked by name, says what it does, and is applied to the clip in one change", () => {
  const { store } = show();
  const menu = screen.getByLabelText("Speed ramp") as HTMLSelectElement;
  expect([...menu.options].map((o) => o.text)).toEqual(["Speed up", "Slow down", "Fast, slow, fast", "Slow-motion moment", "Fast start", "Fast finish"]);
  expect(screen.getByText("Starts as it is and ends at a third of the speed.")).toBeTruthy();
  fireEvent.change(menu, { target: { value: "hero" } });
  expect(screen.getByText("Starts fast, slows to under half speed in the middle, then speeds up again.")).toBeTruthy();
  const before = store.getState().doc;
  const [clipId] = store.getState().selection.clipIds;
  const clip = () => findClip(store.getState().doc, clipId)!.clip;
  expect(screen.queryByRole("button", { name: "Remove ramp" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Apply ramp" }));
  // The clip itself has the ramp: it is still the one clip selected, with its speed keyed.
  expect(store.getState().selection.clipIds).toEqual([clipId]);
  expect(store.getState().doc.tracks.map((t) => t.clips.length)).toEqual(before.tracks.map((t) => t.clips.length));
  expect(clip().keyframes!.speed!.map((k) => k.value)).toEqual([2.5, 0.4, 2.5]);
  expect(store.getState().queue.at(-1)).toMatchObject({ label: "speed ramp" });
  expect(screen.getByRole("button", { name: "Remove ramp" })).toBeTruthy();
  act(() => store.getState().undo());
  expect(clip()).toEqual({ ...findClip(before, clipId)!.clip, keyframes: { speed: [] } });
  expect(screen.queryByRole("button", { name: "Remove ramp" })).toBeNull();
});

it("an audio clip has a speed but no speed ramp", () => {
  const d = sampleDoc();
  d.tracks.find((t) => t.kind === "audio")!.clips = [video("m1", 0, 60, { type: "audio" })];
  show({ doc: d, select: ["m1"] });
  expect(screen.getByRole("heading", { name: "Speed" })).toBeTruthy();
  expect(screen.getByLabelText("Speed")).toBeTruthy();
  expect(screen.queryByLabelText("Speed ramp")).toBeNull();
  expect(screen.queryByRole("button", { name: "Apply ramp" })).toBeNull();
});
