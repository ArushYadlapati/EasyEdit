// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { EffectsPanel } from "@/components/editor/effects-panel";
import { findClip } from "@/lib/editor/store";
import type { Clip, Keyframes } from "@/lib/timeline";
import { fireEvent, render, screen, within } from "../helpers/dom";
import { makeStore, sampleDoc } from "../editor/fixtures";

// Keys an agent set on a text's turns in depth, before Inspect has any field for them.
describe("a text's tilt keys in the Effects tab", () => {
  it("are listed after the colour keys by their names, in degrees, and a typed value is kept inside the tilt's range", () => {
    const doc = sampleDoc();
    const keyframes: Keyframes = { opacity: [{ at: 0, value: 1 }], tiltY: [{ at: 0, value: -80 }, { at: 15, value: 0 }], tiltX: [{ at: 0, value: 30 }] };
    for (const track of doc.tracks) track.clips = track.clips.map((c) => (c.id === "x1" ? ({ ...c, keyframes } as Clip) : c));
    const store = makeStore({ doc });
    store.getState().select(["x1"]);
    render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Opacity", "Lean back", "Turn"]);
    const lean = screen.getByRole("group", { name: "Lean back keyframe at 0.00s" });
    expect(within(lean).getByText("°")).toBeTruthy();
    const value = within(lean).getByLabelText("Value") as HTMLInputElement;
    expect(value.value).toBe("30");
    expect((within(screen.getByRole("group", { name: "Turn keyframe at 0.00s" })).getByLabelText("Value") as HTMLInputElement).value).toBe("-80");
    fireEvent.change(value, { target: { value: "95" } });
    fireEvent.blur(value);
    expect((findClip(store.getState().doc, "x1")!.clip.keyframes as Keyframes).tiltX).toEqual([{ at: 0, value: 80 }]);
  });
});
