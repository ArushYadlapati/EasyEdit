// @vitest-environment happy-dom
// Tilt, in Inspect's Position section.
import { beforeEach, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Inspector } from "@/components/editor/inspector";
import { MediaProvider } from "@/components/editor/media/media-context";
import { FOLDS_KEY } from "@/lib/editor/inspector-folds";
import { findClip, viewDoc, type EditorStore } from "@/lib/editor/store";
import { DEFAULT_TRANSFORM, type Clip, type Tilt } from "@/lib/timeline";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { act, fireEvent, render, screen, within } from "../helpers/dom";
import { openEverySection } from "../helpers/folds";
import { assetView, pretendMediaServices } from "../helpers/media-services";

beforeEach(openEverySection);

// change: what is done to the sample project's clips before it opens. The clip with that id is then selected, with the
// playhead at frame 10.
function open(id: string, { canEdit = true, change = (clips: Clip[]) => clips } = {}): EditorStore {
  const doc = sampleDoc();
  for (const track of doc.tracks) track.clips = change(track.clips);
  const store = makeStore({ doc, canEdit });
  store.getState().select([id]);
  store.getState().seek(10);
  render(
    <EditorProvider store={store}>
      <MediaProvider services={pretendMediaServices([assetView()])}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  return store;
}
const withClip = (id: string, extra: Record<string, unknown>) => (clips: Clip[]) => clips.map((c) => (c.id === id ? ({ ...c, ...extra } as Clip) : c));
const tiltOf = (store: EditorStore, id: string) => (findClip(viewDoc(store.getState()), id)!.clip as { tilt?: Tilt | null }).tilt;
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = (label: string, value: string) => {
  fireEvent.change(field(label), { target: { value } });
  fireEvent.blur(field(label));
};
const HINT = "Leans and turns the clip in depth, like a card seen at an angle. Its box on the preview stays flat, as the clip is before the tilt.";

it("a title's Position has a Tilt group of Lean back and Turn, each with a diamond, and a typed lean is saved as one change", () => {
  const store = open("x1");
  const group = screen.getByRole("group", { name: "Tilt" });
  expect([...group.querySelectorAll("input, button")].map((c) => c.getAttribute("aria-label"))).toEqual(["Lean back", "Add Lean back keyframe", "Turn", "Add Turn keyframe"]);
  expect([field("Lean back").value, field("Turn").value]).toEqual(["0", "0"]);
  expect(within(group).getByText("Tilt")).toBeTruthy();
  // Flat, it has no eye to set and nothing to explain.
  expect(screen.queryByLabelText("Perspective")).toBeNull();
  expect(screen.queryByText(HINT)).toBeNull();
  fireEvent.change(field("Lean back"), { target: { value: "65" } });
  expect(tiltOf(store, "x1")).toEqual({ x: 65, y: 0 }); // shown as it is typed
  expect(store.getState().queue).toEqual([]);
  fireEvent.blur(field("Lean back"));
  expect(store.getState().queue).toMatchObject([{ label: "tilt", ops: [{ op: "update_clip", clipId: "x1", patch: { tilt: { x: 65, y: 0 } } }] }]);
  // Tilted, the eye can be set, and the section says the box on the preview is the clip flat.
  expect(field("Perspective").value).toBe("1.2");
  expect(screen.getByText(HINT)).toBeTruthy();
  act(() => store.getState().undo());
  expect(tiltOf(store, "x1")).toBeNull();
  expect(screen.queryByLabelText("Perspective")).toBeNull();
  expect(screen.queryByText(HINT)).toBeNull();
});

it("Turn keeps the lean, Perspective keeps both turns, and a turn past 80 degrees is held at 80", () => {
  const store = open("c1", { change: withClip("c1", { tilt: { x: 30, y: 0 } }) });
  type("Turn", "-95");
  expect(tiltOf(store, "c1")).toEqual({ x: 30, y: -80 });
  expect(field("Turn").value).toBe("-80");
  type("Perspective", "0.6");
  expect(tiltOf(store, "c1")).toEqual({ x: 30, y: -80, perspective: 0.6 });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["tilt", "tilt"]);
});

it("both turns typed back to 0 take the tilt off", () => {
  const store = open("c1", { change: withClip("c1", { tilt: { x: 30, y: 0 } }) });
  type("Lean back", "0");
  expect(tiltOf(store, "c1")).toBeNull();
  expect(screen.queryByLabelText("Perspective")).toBeNull();
});

it("Perspective typed back to the usual eye on a flat clip stays under the hand until it is saved, then goes", () => {
  const store = open("c1", { change: withClip("c1", { tilt: { x: 0, y: 0, perspective: 2 } }) });
  fireEvent.change(field("Perspective"), { target: { value: "1.2" } });
  expect(tiltOf(store, "c1")).toBeNull(); // shown as it is typed: flat, with the usual eye
  expect(screen.queryByLabelText("Perspective")).not.toBeNull();
  fireEvent.blur(field("Perspective"));
  expect(store.getState().queue).toMatchObject([{ label: "tilt", ops: [{ op: "update_clip", clipId: "c1", patch: { tilt: null } }] }]);
  expect(screen.queryByLabelText("Perspective")).toBeNull();
});

it("a turn's diamond keys it at the playhead, and a keyed turn typed there changes that key", () => {
  const store = open("x1", { change: withClip("x1", { tilt: { x: 0, y: 20 } }) });
  fireEvent.click(screen.getByRole("button", { name: "Add Turn keyframe" }));
  expect(store.getState().queue).toMatchObject([{ label: "keyframe", ops: [{ op: "update_clip", clipId: "x1", patch: { keyframes: { tiltY: [{ at: 10, value: 20 }] } } }] }]);
  expect(screen.getByRole("button", { name: "Remove Turn keyframe" }).getAttribute("aria-pressed")).toBe("true");
  type("Turn", "-40");
  const clip = findClip(viewDoc(store.getState()), "x1")!.clip;
  expect(clip.keyframes?.tiltY).toEqual([{ at: 10, value: -40 }]);
  expect(tiltOf(store, "x1")).toEqual({ x: 0, y: 20 }); // the tilt's own turn is where the key falls back to
  expect(field("Turn").value).toBe("-40");
});

it("an image has it too", () => {
  open("c1", { change: withClip("c1", { type: "image" }) });
  expect(screen.getByRole("group", { name: "Tilt" })).toBeTruthy();
});

it.each<[string, Clip]>([
  ["an empty slot", { id: "p1", type: "placeholder", accepts: "visual", slot: { name: "hero" }, start: 200, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip],
  ["a light", { id: "p1", type: "light", light: "dust", seed: 7, color: "#fff4dc", start: 200, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip],
])("%s, which has a Position, has no Tilt", (_, clip) => {
  open("p1", { change: (clips) => (clips.some((c) => c.id === "c1") ? [...clips, clip] : clips) });
  expect(screen.getByRole("heading", { name: "Position" })).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Tilt" })).toBeNull();
});

it("a viewer sees a clip's tilt and cannot change it", () => {
  open("c1", { canEdit: false, change: withClip("c1", { tilt: { x: 0, y: 45, perspective: 2 } }) });
  expect([field("Lean back").value, field("Turn").value, field("Perspective").value]).toEqual(["0", "45", "2"]);
  for (const label of ["Lean back", "Turn", "Perspective"]) expect(field(label).disabled, label).toBe(true);
  expect((screen.getByRole("button", { name: "Add Turn keyframe" }) as HTMLButtonElement).disabled).toBe(true);
});

it("a folded Position says a tilted clip is changed", () => {
  window.localStorage.setItem(FOLDS_KEY, JSON.stringify({ "text.position": false }));
  open("x1", { change: withClip("x1", { tilt: { x: 60, y: 0 } }) });
  const heading = screen.getByRole("button", { name: /^Position/ });
  expect(heading.getAttribute("aria-expanded")).toBe("false");
  expect(heading.textContent).toContain("Changed: Tilt");
});
