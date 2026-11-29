// @vitest-environment happy-dom
import { beforeEach, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { EffectsPanel } from "@/components/editor/effects-panel";
import { Inspector } from "@/components/editor/inspector";
import { MediaProvider } from "@/components/editor/media/media-context";
import { findClip } from "@/lib/editor/store";
import type { Mask, MediaClip, TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { act, fireEvent, render, screen, within } from "../helpers/dom";
import { assetView, pretendMediaServices } from "../helpers/media-services";
import { openEverySection } from "../helpers/folds";

// These tests are about what the sections hold, so every section starts open.
beforeEach(openEverySection);

const MASK: Mask = { shape: "ellipse", x: 0.5, y: 0.5, width: 0.6, height: 0.6, feather: 0.1 };

function show(change: (clip: MediaClip) => void = () => {}) {
  const d: TimelineDoc = sampleDoc();
  const c1 = findClip(d, "c1")!.clip as MediaClip;
  c1.mask = { ...MASK };
  change(c1);
  const store = makeStore({ doc: d });
  store.getState().select(["c1"]);
  render(
    <EditorProvider store={store}>
      <MediaProvider services={pretendMediaServices([assetView()])}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  const clip = () => findClip(store.getState().doc, "c1")!.clip as MediaClip;
  const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
  const type = (name: string, value: string) => {
    fireEvent.change(field(name), { target: { value } });
    fireEvent.blur(field(name));
  };
  return { store, clip, field, type };
}

it("the mask's middle and size have a keyframe diamond each, the soft edge none", () => {
  show();
  for (const name of ["Mask X", "Mask Y", "Mask width", "Mask height"]) expect(screen.getByRole("button", { name: `Add ${name} keyframe` })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Soft edge keyframe/ })).toBeNull();
});

it("a diamond keys the mask at the playhead, and a keyed field then types a keyframe there and shows the value at the playhead", () => {
  const { store, clip, field, type } = show();
  act(() => store.getState().seek(10));
  fireEvent.click(screen.getByRole("button", { name: "Add Mask X keyframe" }));
  expect(clip().keyframes).toEqual({ maskX: [{ at: 10, value: 0.5 }] });
  expect(store.getState().queue.at(-1)!.label).toBe("keyframe");
  expect(screen.getByRole("button", { name: "Remove Mask X keyframe" })).toBeTruthy();
  act(() => store.getState().seek(20));
  type("Mask X", "80");
  expect(clip().keyframes!.maskX).toEqual([{ at: 10, value: 0.5 }, { at: 20, value: 0.8 }]);
  expect(clip().mask).toEqual(MASK); // the mask's own middle is where it was
  act(() => store.getState().seek(15));
  expect(field("Mask X").value).toBe("65");
  // A part that is not keyed is the mask's own, as before.
  type("Mask Y", "30");
  expect(clip().mask).toEqual({ ...MASK, y: 0.3 });
});

it("turning the mask off takes its keyframes with it", () => {
  const { clip } = show((c) => (c.keyframes = { maskX: [{ at: 0, value: 0.2 }, { at: 20, value: 0.8 }] }));
  fireEvent.click(screen.getByRole("switch", { name: "Show only part of the picture" }));
  expect([clip().mask, clip().keyframes]).toEqual([null, { maskX: [] }]);
  expect(screen.queryByRole("button", { name: /Mask X keyframe/ })).toBeNull();
});

it("a moving mask's keyframes are listed in the Effects tab in percent, and can be typed there", () => {
  const d = sampleDoc();
  const c1 = findClip(d, "c1")!.clip as MediaClip;
  c1.mask = { ...MASK };
  c1.keyframes = { maskWidth: [{ at: 0, value: 0.6 }, { at: 20, value: 0.9 }] };
  const store = makeStore({ doc: d });
  store.getState().select(["c1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  const rows = within(screen.getByRole("group", { name: "Mask width" }));
  const values = rows.getAllByLabelText(/^Value/) as HTMLInputElement[];
  expect(values.map((box) => box.value)).toEqual(["60", "90"]);
  fireEvent.change(values[1], { target: { value: "75" } });
  fireEvent.blur(values[1]);
  expect((findClip(store.getState().doc, "c1")!.clip as MediaClip).keyframes!.maskWidth).toEqual([{ at: 0, value: 0.6 }, { at: 20, value: 0.75 }]);
});
