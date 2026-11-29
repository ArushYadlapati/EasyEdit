// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Inspector } from "@/components/editor/inspector";
import { MediaProvider } from "@/components/editor/media/media-context";
import { findClip } from "@/lib/editor/store";
import type { AssetView } from "@/lib/media/types";
import type { MediaClip, TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc, video } from "../editor/fixtures";
import { cleanup, fireEvent, render, screen } from "../helpers/dom";
import { openEverySection } from "../helpers/folds";
import { assetView, pretendMediaServices } from "../helpers/media-services";

// These tests are about what the Speed section holds, so every section starts open.
beforeEach(openEverySection);

// The sample project with its first clip changed: c1 is a video of asset "a" on frames 0 to 30.
function withClip(extra: Record<string, unknown>): TimelineDoc {
  const d = sampleDoc();
  d.tracks[0].clips[0] = video("c1", 0, 30, extra);
  return d;
}
function show(doc: TimelineDoc, options: { canEdit?: boolean; fps?: number | null; select?: string; asset?: Partial<AssetView> } = {}) {
  const store = makeStore({ doc, canEdit: options.canEdit ?? true });
  store.getState().select([options.select ?? "c1"]);
  render(
    <EditorProvider store={store}>
      <MediaProvider services={pretendMediaServices([assetView({ fps: options.fps === undefined ? 30 : options.fps, ...options.asset })])}>
        <Inspector />
      </MediaProvider>
    </EditorProvider>,
  );
  return store;
}
const toggle = () => screen.queryByRole("switch", { name: "Smooth slow motion" }) as HTMLButtonElement | null;
const c1 = (store: ReturnType<typeof makeStore>) => findClip(store.getState().doc, "c1")!.clip as MediaClip;

describe("Smooth slow motion in the Speed section", () => {
  it("is offered while a video is slower than recorded, and turns frame blending on and off in one change each", () => {
    const store = show(withClip({ speed: 0.5 }));
    expect(toggle()!.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle()!);
    expect(store.getState().queue).toMatchObject([{ label: "smooth slow motion", ops: [{ op: "update_clip", clipId: "c1", patch: { frameBlend: true } }] }]);
    expect(c1(store).frameBlend).toBe(true);
    expect(toggle()!.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle()!);
    expect(c1(store).frameBlend).toBe(false);
    store.getState().undo();
    expect(c1(store).frameBlend).toBe(true);
  });

  it("says plainly that it blends frames and makes no new ones", () => {
    show(withClip({ speed: 0.5 }));
    expect(screen.getByText("Fades each frame into the next, so slowed footage moves evenly. It blends frames and makes no new ones, so fast movement can show a faint double image.")).toBeTruthy();
  });

  it("is not offered at full speed or faster, backward, on a held frame or on sound", () => {
    for (const extra of [{}, { speed: 2 }, { in: 20, speed: -0.5 }, { speed: 0 }]) {
      show(withClip(extra));
      expect(toggle(), JSON.stringify(extra)).toBeNull();
      cleanup();
    }
    const sound = sampleDoc();
    sound.tracks[3].clips = [video("m1", 0, 30, { type: "audio", speed: 0.5 })];
    show(sound, { select: "m1" });
    expect(screen.getByLabelText("Speed")).toBeTruthy();
    expect(toggle()).toBeNull();
  });

  it("keeps the switch through a speed that hides it: slowed again, it is still on", () => {
    const store = show(withClip({ speed: 1, frameBlend: true }));
    expect(toggle()).toBeNull();
    fireEvent.change(screen.getByLabelText("Speed"), { target: { value: "50" } });
    fireEvent.blur(screen.getByLabelText("Speed"));
    expect(c1(store).speed).toBe(0.5);
    expect(toggle()!.getAttribute("aria-checked")).toBe("true");
  });

  it("cannot be flipped by a viewer", () => {
    const store = show(withClip({ speed: 0.5 }), { canEdit: false });
    expect(toggle()!.disabled).toBe(true);
    expect(toggle()!.hasAttribute("data-edit-control")).toBe(true);
    fireEvent.click(toggle()!);
    expect(store.getState().queue).toEqual([]);
  });

  it("while it is on, says where footage with more frames than its copy keeps is drawn from", () => {
    const words = /shot at 120 frames a second/;
    show(withClip({ speed: 0.25, frameBlend: true }), { fps: 120 });
    expect(screen.getByText(words).textContent).toBe(
      "This was shot at 120 frames a second. The export draws it from the original file to use them all, where this browser can read it. The preview plays a copy with 30.",
    );
    cleanup();
    show(withClip({ speed: 0.25 }), { fps: 120 }); // off: nothing is read from the original
    expect(screen.queryByText(words)).toBeNull();
    cleanup();
    show(withClip({ speed: 0.25, frameBlend: true }), { fps: 30 });
    expect(screen.queryByText(/frames a second/)).toBeNull();
    cleanup();
    // A video with no copy plays its original in the editor too: there is no copy to speak of.
    show(withClip({ speed: 0.25, frameBlend: true }), { fps: 120, asset: { previewStatus: "none", previewFileId: null } });
    expect(screen.queryByText(/frames a second/)).toBeNull();
  });
});
