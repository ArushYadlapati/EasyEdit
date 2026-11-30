// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { EffectsPanel } from "@/components/editor/effects-panel";
import { Inspector } from "@/components/editor/inspector";
import { ClipView } from "@/components/editor/timeline/clip-view";
import { findClip } from "@/lib/editor/store";
import { DEFAULT_TRANSFORM, applyOps, prepareOps, type CameraClip, type Clip, type TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { act, fireEvent, render, screen, within } from "../helpers/dom";
import { openEverySection } from "../helpers/folds";

// A camera clip in the editor: its Camera section in Inspect (where it looks, its zoom and roll with their diamonds,
// its shake), the Depth of the clips it moves, its keyframes in the Effects tab and its look on the timeline.

beforeEach(openEverySection);

const camera = (extra: Partial<CameraClip> = {}): Clip => ({ id: "k1", type: "camera", start: 0, duration: 60, transform: { ...DEFAULT_TRANSFORM }, ...extra });
// The sample project (1080 × 1920) with an overlay track o1 over its video track, and a camera on it: v1 [c1, c2],
// o1 [k1 0-60], t1 [x1, x2], cap, a1.
function filmed(clip: Clip = camera()): TimelineDoc {
  return applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, { op: "add_clip", trackId: "o1", clip }])).doc;
}
function inspect({ canEdit = true, doc = filmed(), id = "k1" }: { canEdit?: boolean; doc?: TimelineDoc; id?: string } = {}) {
  const store = makeStore({ doc, canEdit });
  store.getState().select([id]);
  const view = render(<EditorProvider store={store}><Inspector /></EditorProvider>);
  const controls = () => [...view.container.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>("[data-edit-control]")];
  const names = () => controls().map((control) => `${control.tagName.toLowerCase()} ${control.getAttribute("aria-label") ?? (control.tagName === "BUTTON" ? control.textContent : control.labels?.[0]?.querySelector("span")?.textContent)}`);
  return { store, controls, names };
}
const camOf = (store: ReturnType<typeof makeStore>) => findClip(store.getState().doc, "k1")!.clip as CameraClip;
function type(label: string, value: string) {
  const box = screen.getByLabelText(label);
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
}

describe("a camera in Inspect", () => {
  it("has its Camera section, then its timing, both open, with a diamond for each part of its move", () => {
    const { names } = inspect();
    expect(screen.getAllByRole("button", { expanded: true }).map((heading) => heading.textContent)).toEqual(["Camera", "Timing"]);
    expect(screen.getByRole("heading", { level: 2, name: "Camera" })).toBeTruthy();
    expect(names()).toEqual([
      "input Look at X", "button Add Look at X keyframe", "input Look at Y", "button Add Look at Y keyframe",
      "input Zoom", "button Add Zoom keyframe", "input Roll", "button Add Roll keyframe",
      "input Shake", "input Start", "input Length",
    ]);
    expect(screen.getByText("Moves the clips on the tracks under it, each as far as its Depth says. Roll turns the camera, so the picture turns the other way.")).toBeTruthy();
    expect(screen.getByText("Footage that fills the frame shows its edges once the camera pans or pulls back. Scale the footage up a little to keep them out.")).toBeTruthy();
  });

  it("shows where it looks in pixels, its zoom and roll as they are at the playhead", () => {
    inspect({ doc: filmed(camera({ transform: { ...DEFAULT_TRANSFORM, x: 0.6, rotation: -4 }, keyframes: { scale: [{ at: 0, value: 1 }, { at: 30, value: 1.5 }] } })) });
    expect((screen.getByLabelText("Look at X") as HTMLInputElement).value).toBe("648");
    expect((screen.getByLabelText("Look at Y") as HTMLInputElement).value).toBe("960");
    expect((screen.getByLabelText("Zoom") as HTMLInputElement).value).toBe("100");
    expect((screen.getByLabelText("Roll") as HTMLInputElement).value).toBe("-4");
  });

  it("typing a zoom or a roll moves the camera, one change each, read as a camera's", () => {
    const { store } = inspect();
    type("Zoom", "130");
    type("Roll", "5");
    expect(camOf(store).transform).toMatchObject({ scale: 1.3, rotation: 5 });
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["camera zoom", "camera roll"]);
    type("Look at X", "1000");
    type("Look at Y", "500");
    expect(store.getState().queue.map((edit) => edit.label).slice(2)).toEqual(["camera move", "camera move"]);
  });

  it("a diamond keys that part of the move at the playhead, and a typed value then keys it there", () => {
    const { store } = inspect();
    fireEvent.click(screen.getByRole("button", { name: "Add Zoom keyframe" }));
    expect(camOf(store).keyframes?.scale).toEqual([{ at: 0, value: 1 }]);
    expect(screen.getByRole("button", { name: "Remove Zoom keyframe" })).toBeTruthy();
    act(() => store.getState().seek(45));
    type("Zoom", "140");
    expect(camOf(store).keyframes?.scale).toEqual([{ at: 0, value: 1 }, { at: 45, value: 1.4 }]);
    expect(camOf(store).transform.scale).toBe(1);
  });

  it("Shake shakes it, and then shows how fast; both are sent whole", () => {
    const { store, names } = inspect();
    expect(screen.queryByLabelText("Speed")).toBeNull();
    type("Shake", "30");
    expect(camOf(store).shake).toEqual({ amount: 0.3 });
    expect(names()).toContain("input Speed");
    expect((screen.getByLabelText("Speed") as HTMLInputElement).value).toBe("100");
    type("Speed", "200");
    expect(camOf(store).shake).toEqual({ amount: 0.3, speed: 2 });
    type("Shake", "0");
    expect(camOf(store).shake).toBeNull();
    expect(screen.queryByLabelText("Speed")).toBeNull();
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["camera shake", "camera shake", "camera shake"]);
  });

  it("a viewer can change none of it", () => {
    const { controls } = inspect({ canEdit: false, doc: filmed(camera({ shake: { amount: 0.3 } })) });
    expect(controls().length).toBe(12);
    for (const control of controls()) expect(control.disabled, control.outerHTML.slice(0, 80)).toBe(true);
  });
});

describe("Depth in Position", () => {
  const position = () => document.querySelector<HTMLElement>('[data-section="position"]')!;

  it("shows on a clip a camera is in front of, as 100% at first, with what it means", () => {
    inspect({ id: "c1" });
    const section = position();
    expect((within(section).getByLabelText("Depth") as HTMLInputElement).value).toBe("100");
    expect(within(section).getByText("How far the camera in front moves this clip: 100% moves with it, 0% stays put, 200% moves twice as far, like something near.")).toBeTruthy();
  });

  it("typing it sets how far the camera moves the clip, held inside 0 to 200%", () => {
    const { store } = inspect({ id: "c1" });
    type("Depth", "50");
    expect(findClip(store.getState().doc, "c1")!.clip).toMatchObject({ depth: 0.5 });
    type("Depth", "500");
    expect(findClip(store.getState().doc, "c1")!.clip).toMatchObject({ depth: 2 });
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["depth change", "depth change"]);
  });

  it("is not there where no camera is in front, so it would do nothing, unless the clip has a depth to take back", () => {
    inspect({ id: "x1" });
    // Follow's own Depth, how far Stick to the background moves it, is another field in another section.
    expect(within(position()).queryByLabelText("Depth")).toBeNull();
  });

  it("stays on a clip whose depth was set, with no camera in front any more, so it can be set back", () => {
    const doc = applyOps(sampleDoc(), prepareOps([{ op: "update_clip", clipId: "c1", patch: { depth: 0.4 } }])).doc;
    inspect({ doc, id: "c1" });
    expect((screen.getByLabelText("Depth") as HTMLInputElement).value).toBe("40");
    expect(within(position()).getByText("No camera is in front of this clip, so its depth does nothing. Set it back to 100% to move with a camera as a new clip does.")).toBeTruthy();
    expect(within(position()).queryByText(/How far the camera in front/)).toBeNull();
  });

  it("typed back to 100% with no camera in front, stays under the hand until it is saved", () => {
    const doc = applyOps(sampleDoc(), prepareOps([{ op: "update_clip", clipId: "x1", patch: { depth: 0.5 } }])).doc;
    const { store } = inspect({ doc, id: "x1" });
    const box = within(position()).getByLabelText("Depth") as HTMLInputElement;
    box.focus();
    for (const value of ["1", "10", "100"]) fireEvent.change(box, { target: { value } });
    expect(box.isConnected).toBe(true);
    expect(document.activeElement).toBe(box);
    expect(store.getState().queue).toEqual([]);
    fireEvent.blur(box);
    expect(findClip(store.getState().doc, "x1")!.clip).toMatchObject({ depth: 1 });
    expect(store.getState().queue.map((edit) => edit.label)).toEqual(["depth change"]);
    // Saved at 100% with no camera, it has nothing to do, so it goes.
    expect(within(position()).queryByLabelText("Depth")).toBeNull();
  });
});

it("the Effects tab lists its keyframes by the names its fields go by", () => {
  const store = makeStore({ doc: filmed(camera({ keyframes: { scale: [{ at: 0, value: 1 }, { at: 30, value: 1.5 }], rotation: [{ at: 0, value: 0 }, { at: 30, value: -3 }] } })) });
  store.getState().select(["k1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  expect(screen.getByText("Keyframes")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Zoom" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Roll" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Zoom keyframe at 1.00s" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Scale" })).toBeNull();
  expect(screen.queryByText("Transitions")).toBeNull();
});

describe("on the timeline", () => {
  const show = (zoom: number) => {
    const clip = camera();
    const track = { id: "o1", kind: "overlay" as const, name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [clip] };
    render(
      <EditorProvider store={makeStore({ doc: filmed() })}>
        <ClipView clip={clip} track={track} zoom={zoom} fps={30} selected={false} hidden={false} locked={false} still />
      </EditorProvider>,
    );
    return screen.getByRole("button", { name: "Camera clip, 0:00:00 to 0:02:00" });
  };

  it("it is named, has its own colour, and shows a film camera before its name where it has the room", () => {
    const box = show(4);
    expect(box.textContent).toBe("Camera");
    expect(box.className).toContain("bg-ed-clip-camera");
    const sample = box.querySelector("[data-clip-sample]")!;
    expect(sample.getAttribute("aria-hidden")).toBe("true");
    expect(sample.querySelector("svg")).toBeTruthy();
  });

  it("a narrow one keeps its room for the name", () => {
    const box = show(1);
    expect(box.querySelector("[data-clip-sample]")).toBeNull();
    expect(box.textContent).toBe("Camera");
  });
});
