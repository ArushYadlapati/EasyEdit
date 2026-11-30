// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { TopBar } from "@/components/editor/top-bar";
import { ContextMenuProvider } from "@/components/ui/context-menu";
import { LIGHT_SECONDS } from "@/lib/editor/lights";
import { findClip } from "@/lib/editor/store";
import { makeStore } from "../editor/fixtures";
import { act, fireEvent, render, screen } from "../helpers/dom";
import { installTimelineStubs, renderTimeline, x, y } from "../helpers/timeline-harness";

// The two ways to add a light besides the Built-in tab's tiles: the top bar's search and the timeline's right-click.

// The one light in the project, with the track it is on.
function theLight(store: ReturnType<typeof makeStore>) {
  const [id] = store.getState().selection.clipIds;
  return findClip(store.getState().doc, id)!;
}

it("the search adds the light that was asked for, at the playhead, and selects it", () => {
  const store = makeStore();
  act(() => store.getState().seek(70));
  render(<EditorProvider store={store}><TopBar spaceSlug="seattle-solvers" onShowShortcuts={() => {}} /></EditorProvider>);
  const search = screen.getByRole("combobox", { name: "Search tools and actions" });
  fireEvent.focus(search);
  fireEvent.change(search, { target: { value: "snow" } });
  fireEvent.click(screen.getByRole("option", { name: /Add snow/ }));
  expect(theLight(store).clip).toMatchObject({ type: "light", light: "snow", start: 70, duration: LIGHT_SECONDS * store.getState().doc.fps, color: "#ffffff" });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["add light"]);
});

describe("the timeline's right-click", () => {
  installTimelineStubs();
  const withMenus = { wrap: (timeline: ReactNode) => <ContextMenuProvider>{timeline}</ContextMenuProvider> };

  it("Add light puts a lens flare at the playhead, in front of the pictures, and selects it", () => {
    const store = makeStore();
    const t = renderTimeline(store, withMenus);
    act(() => store.getState().seek(12)); // inside c1, so the flare gets an overlay track of its own
    fireEvent.contextMenu(t.lanes[2], { clientX: x(200), clientY: y(2), button: 2 });
    fireEvent.click(screen.getByRole("menuitem", { name: "Add light" }));
    const { clip, track } = theLight(store);
    expect(clip).toMatchObject({ type: "light", light: "flare", start: 12, blend: "screen" });
    expect(track).toMatchObject({ kind: "overlay", name: "Overlay 1" });
    expect(store.getState().doc.tracks.map((tr) => tr.kind)).toEqual(["video", "overlay", "text", "caption", "audio"]);
    act(() => store.getState().undo());
    expect(store.getState().doc.tracks.map((tr) => tr.kind)).toEqual(["video", "text", "caption", "audio"]);
  });
});
