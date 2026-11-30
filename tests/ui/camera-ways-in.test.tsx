// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { LeftPanel } from "@/components/editor/left-panel";
import { TopBar } from "@/components/editor/top-bar";
import { ContextMenuProvider } from "@/components/ui/context-menu";
import { CAMERA_SECONDS } from "@/lib/editor/camera";
import { findClip } from "@/lib/editor/store";
import { makeStore } from "../editor/fixtures";
import { act, fireEvent, render, screen, within } from "../helpers/dom";
import { installTimelineStubs, renderTimeline, x, y } from "../helpers/timeline-harness";

// The three ways to add a camera: the Built-in tab's Layers, the top bar's search and the timeline's right-click.

// The one camera in the project, with the track it is on.
function theCamera(store: ReturnType<typeof makeStore>) {
  const [id] = store.getState().selection.clipIds;
  return findClip(store.getState().doc, id)!;
}

describe("Built-in → Layers", () => {
  function setup(canEdit = true) {
    const store = makeStore({ canEdit });
    render(<EditorProvider store={store}><ContextMenuProvider><LeftPanel /></ContextMenuProvider></EditorProvider>);
    fireEvent.click(screen.getByRole("tab", { name: "Built-in" }));
    return { store, layers: screen.getByRole("region", { name: "Layers" }) };
  }

  it("has a Camera button after the adjustment layer, which says what a camera does", () => {
    const { layers } = setup();
    expect([...layers.querySelectorAll<HTMLButtonElement>("button[data-edit-control]")].map((b) => [b.getAttribute("aria-label"), b.textContent])).toEqual([
      ["Add adjustment layer", "Adjustment layer"],
      ["Add camera", "Camera"],
    ]);
    expect(within(layers).getByText("Adds a camera at the playhead that pans, zooms and rolls the pictures under it, each by its depth, for a move with parallax.")).toBeTruthy();
  });

  it("adds a camera at the playhead in front of the pictures, for five seconds, selected, in one step to undo", () => {
    const { store, layers } = setup();
    act(() => store.getState().seek(70)); // past the clips on the video track
    fireEvent.click(within(layers).getByRole("button", { name: "Add camera" }));
    const { clip, track } = theCamera(store);
    expect(track.id).toBe("v1");
    expect(clip).toMatchObject({ type: "camera", start: 70, duration: CAMERA_SECONDS * store.getState().doc.fps });
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["add camera"]);
    act(() => store.getState().undo());
    expect(store.getState().doc.tracks.flatMap((t) => t.clips).some((c) => c.type === "camera")).toBe(false);
  });

  it("a viewer sees it disabled, and it adds nothing", () => {
    const { store, layers } = setup(false);
    const button = within(layers).getByRole("button", { name: "Add camera" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(store.getState().queue).toEqual([]);
  });
});

it("the search adds a camera at the playhead and selects it, found by camera, parallax or a dolly", () => {
  const store = makeStore();
  act(() => store.getState().seek(70));
  render(<EditorProvider store={store}><TopBar spaceSlug="seattle-solvers" onShowShortcuts={() => {}} /></EditorProvider>);
  const search = screen.getByRole("combobox", { name: "Search tools and actions" });
  fireEvent.focus(search);
  for (const word of ["camera", "parallax", "dolly"]) {
    fireEvent.change(search, { target: { value: word } });
    expect(screen.getAllByRole("option")[0].textContent).toContain("Add camera");
  }
  fireEvent.click(screen.getByRole("option", { name: /Add camera/ }));
  expect(theCamera(store).clip).toMatchObject({ type: "camera", start: 70 });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["add camera"]);
});

describe("the timeline's right-click", () => {
  installTimelineStubs();
  const withMenus = { wrap: (timeline: ReactNode) => <ContextMenuProvider>{timeline}</ContextMenuProvider> };

  it("Add camera puts one at the playhead, in front of the pictures and under the text, and selects it", () => {
    const store = makeStore();
    const t = renderTimeline(store, withMenus);
    act(() => store.getState().seek(12)); // inside c1, so the camera gets an overlay track of its own
    fireEvent.contextMenu(t.lanes[2], { clientX: x(200), clientY: y(2), button: 2 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Add camera" }));
    const { clip, track } = theCamera(store);
    expect(clip).toMatchObject({ type: "camera", start: 12 });
    expect(track).toMatchObject({ kind: "overlay", name: "Overlay 1" });
    expect(store.getState().doc.tracks.map((tr) => tr.kind)).toEqual(["video", "overlay", "text", "caption", "audio"]);
  });
});
