// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { LeftPanel } from "@/components/editor/left-panel";
import { ContextMenuProvider } from "@/components/ui/context-menu";
import { LIGHT_SECONDS } from "@/lib/editor/lights";
import { findClip } from "@/lib/editor/store";
import type { LightClip } from "@/lib/timeline";
import { makeStore } from "../editor/fixtures";
import { fireEvent, render, screen, within } from "../helpers/dom";

// The Built-in tab's Lights section: a tile for each kind of light, which adds one at the playhead.
function setup(canEdit = true) {
  const store = makeStore({ canEdit });
  render(<EditorProvider store={store}><ContextMenuProvider><LeftPanel /></ContextMenuProvider></EditorProvider>);
  fireEvent.click(screen.getByRole("tab", { name: "Built-in" }));
  return { store, lights: screen.getByRole("region", { name: "Lights" }) };
}

const tiles = (lights: HTMLElement) => [...lights.querySelectorAll<HTMLButtonElement>("button[data-edit-control]")];
const lightsOf = (store: ReturnType<typeof makeStore>) => store.getState().doc.tracks.flatMap((t) => t.clips).filter((c): c is LightClip => c.type === "light");

it("lists six kinds by name, each a tile with a picture of the light, and says what a tile does", () => {
  const { lights } = setup();
  expect(within(lights).getByRole("heading", { name: "Lights" })).toBeTruthy();
  expect(tiles(lights).map((tile) => [tile.getAttribute("aria-label"), tile.textContent])).toEqual([
    ["Add lens flare", "Lens flare"],
    ["Add light leak", "Light leak"],
    ["Add light rays", "Light rays"],
    ["Add dust", "Dust"],
    ["Add embers", "Embers"],
    ["Add bokeh", "Bokeh"],
  ]);
  for (const tile of tiles(lights)) expect(tile.querySelector("canvas")?.getAttribute("aria-hidden")).toBe("true");
  expect(within(lights).getByText("Adds a light at the playhead, in front of the pictures. Set its colors, size and amount in Inspect.")).toBeTruthy();
});

it("keeps sparks and snow behind More lights, which changes nothing in the project", () => {
  const { store, lights } = setup();
  const more = within(lights).getByRole("button", { name: "More lights" });
  expect(more.getAttribute("aria-expanded")).toBe("false");
  expect(more.hasAttribute("data-edit-control")).toBe(false);
  expect(within(lights).queryByRole("button", { name: "Add snow" })).toBeNull();
  fireEvent.click(more);
  expect(within(lights).getByRole("button", { name: "Hide more lights" }).getAttribute("aria-expanded")).toBe("true");
  expect(tiles(lights).map((tile) => tile.getAttribute("aria-label"))).toEqual(["Add lens flare", "Add light leak", "Add light rays", "Add dust", "Add embers", "Add bokeh", "Add sparks", "Add snow"]);
  expect(store.getState().queue).toEqual([]);
  fireEvent.click(within(lights).getByRole("button", { name: "Hide more lights" }));
  expect(within(lights).queryByRole("button", { name: "Add sparks" })).toBeNull();
});

it("a tile adds that light at the playhead, for five seconds, and selects it, in one step to undo", () => {
  const { store, lights } = setup();
  store.getState().seek(70); // past the clips on the video track
  fireEvent.click(within(lights).getByRole("button", { name: "Add bokeh" }));
  const [id] = store.getState().selection.clipIds;
  const found = findClip(store.getState().doc, id)!;
  expect(found.track.id).toBe("v1");
  expect(found.clip).toMatchObject({ type: "light", light: "bokeh", start: 70, duration: LIGHT_SECONDS * store.getState().doc.fps, blend: "screen" });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["add light"]);
  store.getState().undo();
  expect(lightsOf(store)).toEqual([]);
});

it("a folded kind is added the same way, and two of a kind are scattered differently", () => {
  const { store, lights } = setup();
  fireEvent.click(within(lights).getByRole("button", { name: "More lights" }));
  store.getState().seek(70);
  fireEvent.click(within(lights).getByRole("button", { name: "Add snow" }));
  store.getState().seek(400);
  fireEvent.click(within(lights).getByRole("button", { name: "Add snow" }));
  const added = lightsOf(store);
  expect(added.map((clip) => clip.light)).toEqual(["snow", "snow"]);
  expect(added[0].seed).not.toBe(added[1].seed);
});

it("a viewer sees every tile disabled, and none adds anything", () => {
  const { store, lights } = setup(false);
  expect(tiles(lights).length).toBe(6);
  for (const tile of tiles(lights)) {
    expect(tile.disabled).toBe(true);
    fireEvent.click(tile);
  }
  expect(store.getState().queue).toEqual([]);
  expect(lightsOf(store)).toEqual([]);
});
