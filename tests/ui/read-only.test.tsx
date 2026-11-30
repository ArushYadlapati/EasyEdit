// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { EditorScreen } from "@/components/editor/editor-screen";
import { TAG } from "@/components/ui/cx";
import type { EditorStore } from "@/lib/editor/store";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { fireEvent, render, screen } from "../helpers/dom";
import { rect } from "../helpers/layout";
import { fakeCtx } from "../render/fake-ctx";

// A preview that draws and is laid out, as in tests/ui/preview-canvas.test.tsx, so the selected clip's handles would
// be placed for an editor.
function layOutPreview() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fakeCtx().ctx as never);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-board") ? 572 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute("data-board") ? 992 : 0;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.hasAttribute("data-board")) return rect(200, 40, 572, 992);
    if (this instanceof HTMLCanvasElement) return rect(216, 56, 540, 960);
    if (this.hasAttribute("data-canvas-overlay") || this.querySelector(":scope > [data-frame]")) return rect(200, 40, 572, 992);
    return rect(0, 0, 0, 0);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

function show(canEdit: boolean) {
  const store = makeStore({ canEdit });
  store.getState().select(["x1"]);
  const { container } = render(<EditorProvider store={store}><EditorScreen spaceSlug="seattle-solvers" /></EditorProvider>);
  const controls = [...container.querySelectorAll<HTMLButtonElement>("[data-edit-control]")];
  return { store, container, controls };
}

it("a viewer sees the same screen with no working edit control", () => {
  layOutPreview();
  const { store, container, controls } = show(false);
  expect(controls.length).toBeGreaterThan(10);
  for (const control of controls) expect(control.disabled, control.outerHTML.slice(0, 120)).toBe(true);
  expect(container.querySelector("[data-trim-handle]")).toBeNull();
  expect(container.querySelector("[data-canvas-handle]")).toBeNull();
  // The same tag look as Starter and Soon on the dashboard.
  expect(screen.getByText("View only").className).toBe(TAG);
  expect((screen.getByRole("button", { name: /^Play/ }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole("button", { name: "Export" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByRole("img", { name: "Preview" })).toBeTruthy();
  fireEvent.keyDown(document.body, { key: "Delete" });
  fireEvent.keyDown(document.body, { key: "s" });
  expect(store.getState().doc).toEqual(sampleDoc());
  expect(store.getState().queue).toEqual([]);
});

it("an editor sees those controls working", () => {
  layOutPreview();
  const { store, container, controls } = show(true);
  expect(controls.filter((control) => !control.disabled).length).toBeGreaterThan(10);
  expect(container.querySelector("[data-trim-handle]")).not.toBeNull();
  expect(container.querySelector("[data-canvas-handle]")).not.toBeNull();
  expect(screen.queryByText("View only")).toBeNull();
  fireEvent.keyDown(document.body, { key: "Delete" });
  expect(store.getState().queue).toMatchObject([{ label: "delete" }]);
});

// Every edit control on the screen, by tag and name, in page order, for what is selected. The list is
// exact, so a control that loses data-edit-control (or a new one without it) is noticed.
const TOP = [
  "button Undo", "button Redo", "button Add title", "button Add subtitle", "button Add body text",
  "button Razor", "button Text", "button Shape: Rectangle", "button Arrow", "button Guide", "button Crop", "button Split", "button Delete", "button Ripple delete",
];
const TIMELINE = [
  "button Add track", "button Trim",
  "button Lock track", "button Hide track", "button Track options",
  "button Lock track", "button Hide track", "button Track options",
  "button Lock track", "button Hide track", "button Mute track", "button Track options",
  "button Lock track", "button Mute track", "button Track options",
];
const STATES: [string, (store: EditorStore) => void, string[]][] = [
  [
    "a clip selected",
    (store) => store.getState().select(["x1"]),
    [
      "textarea Text", "button Bold", "button Italic", "button Underline", "button All plain", "select Font", "input Size", "select Weight", "input Color", "input Hex color", "button Gradient", "button Left", "button Center", "button Right",
      "input Letter spacing", "button Add Letter spacing keyframe", "input Line height", "button Wrap lines", "button Outline", "button Shadow", "button Glow", "button Background",
      "input X", "button Add X keyframe", "input Y", "button Add Y keyframe", "input Width", "button Lock aspect ratio", "input Height",
      "input Scale", "button Add Scale keyframe", "input Rotation", "button Add Rotation keyframe", "input Opacity", "button Add Opacity keyframe", "input Motion blur",
      "input Lean back", "button Add Lean back keyframe", "input Turn", "button Add Turn keyframe",
      "input Start", "input Length", "select Blend mode",
      "input Crop left", "button Add Crop left keyframe", "input Crop top", "button Add Crop top keyframe", "input Crop right", "button Add Crop right keyframe", "input Crop bottom", "button Add Crop bottom keyframe", "button Reset crop",
      "button Also follow size and turn", "button Follow what is under it", "input Amount", "button Stick to the background", "button Make this a slot",
    ],
  ],
  ["nothing selected", (store) => store.getState().select([]), ["select Format", "input Mix volume", "button Add at playhead"]],
  ["a track selected", (store) => store.getState().selectTrack("t1"), ["input Name", "button Locked", "button Hidden", "button Remove track"]],
];

const NATIVE = ["BUTTON", "INPUT", "SELECT", "TEXTAREA"];

// The accessible name, as far as these controls need: aria-label, else the caption of the label
// that wraps the control, else its text.
function nameOf(control: HTMLElement): string {
  const own = control.getAttribute("aria-label");
  if (own) return own;
  const label = control.closest("label");
  const caption = label ? [...label.children].find((c) => c.tagName === "SPAN" && !c.contains(control)) : undefined;
  return (caption ?? control).textContent?.trim() ?? "";
}

function showWith(canEdit: boolean, choose: (store: EditorStore) => void) {
  const store = makeStore({ canEdit });
  choose(store);
  const { container } = render(<EditorProvider store={store}><EditorScreen spaceSlug="seattle-solvers" /></EditorProvider>);
  const controls = [...container.querySelectorAll<HTMLElement>("[data-edit-control]")];
  return { store, container, controls, names: controls.map((c) => `${c.tagName.toLowerCase()} ${nameOf(c)}`) };
}

describe.each(STATES)("with %s", (_state, choose, inspector) => {
  const expected = [...TOP, ...inspector, ...TIMELINE];

  it("a viewer has every edit control on the screen, each one native and disabled", () => {
    const { store, container, controls, names } = showWith(false, choose);
    expect(names).toEqual(expected);
    for (const control of controls) {
      expect(NATIVE, control.outerHTML.slice(0, 120)).toContain(control.tagName);
      expect((control as HTMLButtonElement).disabled, control.outerHTML.slice(0, 120)).toBe(true);
    }
    expect(container.querySelector("[data-trim-handle]")).toBeNull();
    expect((screen.getByRole("button", { name: /^Play/ }) as HTMLButtonElement).disabled).toBe(false);
    const before = store.getState().doc;
    fireEvent.keyDown(document.body, { key: "Delete" });
    fireEvent.keyDown(document.body, { key: "s" });
    expect(store.getState().doc).toBe(before);
    expect(store.getState().queue).toEqual([]);
  });

  it("an editor has the same controls", () => {
    const { names } = showWith(true, choose);
    expect(names).toEqual(expected);
  });
});
