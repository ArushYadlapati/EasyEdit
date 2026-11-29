// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { LeftPanel } from "@/components/editor/left-panel";
import { ContextMenuProvider } from "@/components/ui/context-menu";
import { findClip } from "@/lib/editor/store";
import { makeStore } from "../editor/fixtures";
import { fireEvent, render, screen, within } from "../helpers/dom";

// The left panel with its Built-in tab open.
function setup(canEdit = true) {
  const store = makeStore({ canEdit });
  render(<EditorProvider store={store}><ContextMenuProvider><LeftPanel /></ContextMenuProvider></EditorProvider>);
  fireEvent.click(screen.getByRole("tab", { name: "Built-in" }));
  return store;
}

const addLayer = () => screen.getByRole("button", { name: "Add adjustment layer" }) as HTMLButtonElement;

it("is the left panel's third tab, after Media, and its panel is named for it", () => {
  setup();
  expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Text", "Media", "Built-in", "Captions", "Brand kit"]);
  expect(screen.getByRole("tab", { name: "Built-in" }).getAttribute("aria-selected")).toBe("true");
  expect(screen.getByRole("tabpanel", { name: "Built-in" })).toBeTruthy();
});

it("has a Layers section, which says what an adjustment layer does", () => {
  setup();
  const layers = screen.getByRole("region", { name: "Layers" });
  expect(within(layers).getByRole("heading", { name: "Layers" })).toBeTruthy();
  expect(within(layers).getByRole("button", { name: "Add adjustment layer" }).textContent).toBe("Adjustment layer");
  expect(within(layers).getByText("Adds a layer at the playhead that changes everything under it: color, effects, a grade.")).toBeTruthy();
});

it("the Adjustment layer button adds one at the playhead and selects it, in one step to undo", () => {
  const store = setup();
  store.getState().seek(15);
  expect(addLayer().hasAttribute("data-edit-control")).toBe(true);
  fireEvent.click(addLayer());
  const [id] = store.getState().selection.clipIds;
  expect(findClip(store.getState().doc, id)?.clip).toMatchObject({ type: "adjustment", start: 15 });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["add adjustment layer"]);
  store.getState().undo();
  expect(findClip(store.getState().doc, id)).toBeNull();
});

it("a viewer sees the button disabled, and it adds nothing", () => {
  const store = setup(false);
  expect(addLayer().disabled).toBe(true);
  fireEvent.click(addLayer());
  expect(store.getState().queue).toEqual([]);
  expect(store.getState().doc.tracks.flatMap((t) => t.clips).some((c) => c.type === "adjustment")).toBe(false);
});
