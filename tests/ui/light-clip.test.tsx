// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { EffectsPanel } from "@/components/editor/effects-panel";
import { Inspector } from "@/components/editor/inspector";
import { ClipView } from "@/components/editor/timeline/clip-view";
import { findClip } from "@/lib/editor/store";
import { applyOps, newLightClip, prepareOps, type Clip, type LightClip, type TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { fireEvent, render, screen } from "../helpers/dom";
import { openEverySection } from "../helpers/folds";

// A light clip in the editor as it stands: named for its kind, with the sections every placed clip has.

beforeEach(openEverySection);

const flare = (extra: Partial<LightClip> = {}): Clip => ({ id: "l1", ...newLightClip("flare", { start: 0, duration: 60, seed: 3 }), ...extra });
// The sample project with an overlay track o1 over its video track, and a light on it.
function lit(clip: Clip = flare()): TimelineDoc {
  return applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, { op: "add_clip", trackId: "o1", clip }])).doc;
}
function inspect(canEdit = true) {
  const store = makeStore({ doc: lit(), canEdit });
  store.getState().select(["l1"]);
  const view = render(<EditorProvider store={store}><Inspector /></EditorProvider>);
  const controls = [...view.container.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>("[data-edit-control]")];
  // A field is named by its label; a button by its own words.
  const names = controls.map((control) => `${control.tagName.toLowerCase()} ${control.getAttribute("aria-label") ?? (control.tagName === "BUTTON" ? control.textContent : control.labels?.[0]?.querySelector("span")?.textContent)}`);
  return { store, controls, names };
}

it("the inspector names the light and shows its place, its timing and its blend, with no width or height", () => {
  const { names } = inspect();
  expect(screen.getByRole("heading", { level: 2, name: "Lens flare" })).toBeTruthy();
  expect(screen.getAllByRole("button", { expanded: true }).map((heading) => heading.textContent)).toEqual(["Position", "Timing", "Blend"]);
  expect(names).toEqual([
    "input X", "button Add X keyframe", "input Y", "button Add Y keyframe",
    "input Scale", "button Add Scale keyframe", "input Rotation", "button Add Rotation keyframe", "input Opacity", "button Add Opacity keyframe",
    "input Start", "input Length", "select Blend mode",
  ]);
  expect((screen.getByLabelText("Blend mode") as HTMLSelectElement).value).toBe("screen");
});

it("its fields change the light", () => {
  const { store } = inspect();
  const scale = screen.getByLabelText("Scale");
  fireEvent.change(scale, { target: { value: "150" } });
  fireEvent.blur(scale);
  fireEvent.change(screen.getByLabelText("Blend mode"), { target: { value: "add" } });
  expect(findClip(store.getState().doc, "l1")!.clip).toMatchObject({ type: "light", blend: "add", transform: { scale: 1.5 } });
});

it("a viewer can change none of it", () => {
  const { controls } = inspect(false);
  expect(controls.length).toBeGreaterThan(10);
  for (const control of controls) expect(control.disabled, control.outerHTML.slice(0, 80)).toBe(true);
});

it("the Effects tab lists its keyframes", () => {
  const store = makeStore({ doc: lit(flare({ keyframes: { opacity: [{ at: 0, value: 0 }, { at: 15, value: 1 }] } })) });
  store.getState().select(["l1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  expect(screen.getByText("Keyframes")).toBeTruthy();
  expect(screen.getAllByText("Opacity").length).toBeGreaterThan(0);
});

it("on the timeline it is named for its kind and has its own colour", () => {
  const clip = flare();
  const track = { id: "o1", kind: "overlay" as const, name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [clip] };
  render(
    <EditorProvider store={makeStore({ doc: lit() })}>
      <ClipView clip={clip} track={track} zoom={4} fps={30} selected={false} hidden={false} locked={false} still />
    </EditorProvider>,
  );
  const box = screen.getByRole("button", { name: "Lens flare, 0:00:00 to 0:02:00" });
  expect(box.textContent).toBe("Lens flare");
  expect(box.className).toContain("bg-ed-clip-light");
});
