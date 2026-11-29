// @vitest-environment happy-dom
// Motion blur, in Inspect's Position section.
import { beforeEach, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Inspector } from "@/components/editor/inspector";
import { MediaProvider } from "@/components/editor/media/media-context";
import { findClip, viewDoc, type EditorStore } from "@/lib/editor/store";
import { DEFAULT_TRANSFORM, type Clip } from "@/lib/timeline";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { act, fireEvent, render, screen } from "../helpers/dom";
import { FOLDS_KEY } from "@/lib/editor/inspector-folds";
import { openEverySection } from "../helpers/folds";
import { assetView, pretendMediaServices } from "../helpers/media-services";

beforeEach(openEverySection);

// change: what is done to the sample project before it opens. The clip with that id is then selected.
function open(id: string, { canEdit = true, change = (clips: Clip[]) => clips } = {}): EditorStore {
  const doc = sampleDoc();
  for (const track of doc.tracks) track.clips = change(track.clips);
  const store = makeStore({ doc, canEdit });
  store.getState().select([id]);
  render(
    <EditorProvider store={store}>
      <MediaProvider services={pretendMediaServices([assetView()])}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  return store;
}
const blurOf = (store: EditorStore, id: string) => (findClip(viewDoc(store.getState()), id)!.clip as { motionBlur?: number }).motionBlur;
const field = () => screen.getByLabelText("Motion blur") as HTMLInputElement;
const HINT = /Blurs the clip along its way while keyframes or a transition move, turn or resize it/;

it("a video's Position has Motion blur, none to start with, and a typed percent is saved as one change", () => {
  const store = open("c1");
  expect(field().value).toBe("0");
  expect(screen.queryByText(HINT)).toBeNull();
  fireEvent.change(field(), { target: { value: "50" } });
  expect(blurOf(store, "c1")).toBe(0.5); // shown as it is typed
  expect(store.getState().queue).toEqual([]);
  fireEvent.blur(field());
  expect(store.getState().queue).toMatchObject([{ label: "motion blur", ops: [{ op: "update_clip", clipId: "c1", patch: { motionBlur: 0.5 } }] }]);
  // Once it is on, the section says what it does, and when.
  expect(screen.getByText(HINT).textContent).toContain("50% is how most cameras film.");
  act(() => store.getState().undo());
  expect(blurOf(store, "c1")).toBe(0);
  expect(field().value).toBe("0");
  expect(screen.queryByText(HINT)).toBeNull();
});

it("text has it too, and a percent past the whole frame is held to 100", () => {
  const store = open("x1");
  fireEvent.change(field(), { target: { value: "180" } });
  fireEvent.blur(field());
  expect(blurOf(store, "x1")).toBe(1);
  expect(field().value).toBe("100");
});

it("an empty slot, which draws nothing, has a Position without it", () => {
  const slot = { id: "p1", type: "placeholder", accepts: "visual", slot: { name: "hero" }, start: 200, duration: 30, transform: { ...DEFAULT_TRANSFORM } } as Clip;
  open("p1", { change: (clips) => (clips.some((c) => c.id === "c1") ? [...clips, slot] : clips) });
  expect(screen.getByRole("heading", { name: "Position" })).toBeTruthy();
  expect(screen.queryByLabelText("Motion blur")).toBeNull();
});

it("a viewer sees a clip's motion blur and cannot change it", () => {
  open("c1", { canEdit: false, change: (clips) => clips.map((c) => (c.id === "c1" ? ({ ...c, motionBlur: 0.25 } as Clip) : c)) });
  expect(field().value).toBe("25");
  expect(field().disabled).toBe(true);
});

it("a folded Position says a clip with motion blur is changed", () => {
  window.localStorage.setItem(FOLDS_KEY, JSON.stringify({ "video.position": false }));
  open("c1", { change: (clips) => clips.map((c) => (c.id === "c1" ? ({ ...c, motionBlur: 0.5 } as Clip) : c)) });
  const heading = screen.getByRole("button", { name: /^Position/ });
  expect(heading.getAttribute("aria-expanded")).toBe("false");
  expect(heading.textContent).toContain("Changed: Motion blur");
});
