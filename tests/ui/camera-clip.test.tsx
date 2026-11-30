// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { EffectsPanel } from "@/components/editor/effects-panel";
import { Inspector } from "@/components/editor/inspector";
import { ClipView } from "@/components/editor/timeline/clip-view";
import { findClip } from "@/lib/editor/store";
import { DEFAULT_TRANSFORM, applyOps, prepareOps, type CameraClip, type Clip, type TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { fireEvent, render, screen } from "../helpers/dom";
import { openEverySection } from "../helpers/folds";

// A camera clip in the editor as it stands, before the editor has a Camera section: named, with its timing.

beforeEach(openEverySection);

const camera = (extra: Partial<CameraClip> = {}): Clip => ({ id: "k1", type: "camera", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM }, ...extra });
// The sample project with an overlay track o1 over its video track, and a camera on it.
function filmed(clip: Clip = camera()): TimelineDoc {
  return applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, { op: "add_clip", trackId: "o1", clip }])).doc;
}
function inspect(canEdit = true, clip?: Clip) {
  const store = makeStore({ doc: filmed(clip), canEdit });
  store.getState().select(["k1"]);
  const view = render(<EditorProvider store={store}><Inspector /></EditorProvider>);
  const controls = [...view.container.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>("[data-edit-control]")];
  const names = controls.map((control) => `${control.tagName.toLowerCase()} ${control.getAttribute("aria-label") ?? (control.tagName === "BUTTON" ? control.textContent : control.labels?.[0]?.querySelector("span")?.textContent)}`);
  return { store, controls, names };
}

it("the inspector names the camera and shows its timing", () => {
  const { names } = inspect();
  expect(screen.getByRole("heading", { level: 2, name: "Camera" })).toBeTruthy();
  expect(screen.getAllByRole("button", { expanded: true }).map((heading) => heading.textContent)).toEqual(["Timing"]);
  expect(names).toEqual(["input Start", "input Length"]);
});

it("its timing changes the camera, and a viewer can change none of it", () => {
  const { store } = inspect();
  const length = screen.getByLabelText("Length");
  fireEvent.change(length, { target: { value: "3" } });
  fireEvent.blur(length);
  expect(findClip(store.getState().doc, "k1")!.clip).toMatchObject({ type: "camera", duration: 90 });
  const { controls } = inspect(false);
  for (const control of controls) expect(control.disabled, control.outerHTML.slice(0, 80)).toBe(true);
});

it("the Effects tab lists its keyframes", () => {
  const store = makeStore({ doc: filmed(camera({ keyframes: { scale: [{ at: 0, value: 1 }, { at: 30, value: 1.5 }] } })) });
  store.getState().select(["k1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  expect(screen.getByText("Keyframes")).toBeTruthy();
  expect(screen.getAllByText("Scale").length).toBeGreaterThan(0);
  expect(screen.queryByText("Transitions")).toBeNull();
});

it("on the timeline it is named and has its own colour", () => {
  const clip = camera();
  const track = { id: "o1", kind: "overlay" as const, name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [clip] };
  render(
    <EditorProvider store={makeStore({ doc: filmed() })}>
      <ClipView clip={clip} track={track} zoom={4} fps={30} selected={false} hidden={false} locked={false} still />
    </EditorProvider>,
  );
  const box = screen.getByRole("button", { name: "Camera clip, 0:00:00 to 0:02:00" });
  expect(box.textContent).toBe("Camera");
  expect(box.className).toContain("bg-ed-clip-camera");
});
