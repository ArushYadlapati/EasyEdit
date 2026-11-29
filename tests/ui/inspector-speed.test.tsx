// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { Inspector } from "@/components/editor/inspector";
import { MediaProvider } from "@/components/editor/media/media-context";
import { findClip } from "@/lib/editor/store";
import type { AssetView } from "@/lib/media/types";
import type { MediaClip, TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc, video } from "../editor/fixtures";
import { act, cleanup, fireEvent, render, screen } from "../helpers/dom";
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

describe("a speed that changes along the clip, in the Speed section", () => {
  const UP = [{ at: 0, value: 1 }, { at: 30, value: 3 }];
  const field = () => screen.getByLabelText("Speed") as HTMLInputElement;
  const type = (value: string) => {
    fireEvent.change(field(), { target: { value } });
    fireEvent.blur(field());
  };
  const KEYED_HINT = /This clip.s speed changes as it plays\. The field shows the speed under the playhead/;

  it("starts with the diamond: a keyframe of the speed it has, under the playhead, and nothing else changes", () => {
    const store = show(withClip({ speed: 2 }));
    act(() => store.getState().seek(10));
    expect(screen.queryByText(KEYED_HINT)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add Speed keyframe" }));
    expect(c1(store)).toMatchObject({ speed: 2, duration: 30, keyframes: { speed: [{ at: 10, value: 2 }] } });
    expect(store.getState().queue.at(-1)).toMatchObject({ label: "keyframe" });
    expect(screen.getByText(KEYED_HINT)).toBeTruthy();
    expect(field().value).toBe("200");
    expect(screen.getByRole("button", { name: "Remove Speed keyframe" })).toBeTruthy();
  });

  it("then shows the speed under the playhead, and a typed speed is kept as a keyframe there while the clip keeps its length", () => {
    const store = show(withClip({ keyframes: { speed: UP } }));
    expect(field().value).toBe("100");
    act(() => store.getState().seek(15));
    expect(field().value).toBe("200");
    expect(screen.getByText("2× faster")).toBeTruthy();
    type("50");
    expect(c1(store)).toMatchObject({ duration: 30, speed: 1, keyframes: { speed: [{ at: 0, value: 1 }, { at: 15, value: 0.5 }, { at: 30, value: 3 }] } });
    expect(store.getState().queue.at(-1)).toMatchObject({ label: "speed change" });
    expect(field().value).toBe("50");
    // Slow somewhere along itself now, so its slow motion can be smoothed.
    expect(toggle()).toBeTruthy();
  });

  it("cuts the clip back to end where its file does when a faster speed would play past it", () => {
    // The file is two seconds, 60 frames. The clip plays all of it: 30 frames at a mean of twice the speed.
    const store = show(withClip({ keyframes: { speed: UP } }), { asset: { durationMs: 2000 } });
    act(() => store.getState().seek(29));
    type("1600");
    const clip = c1(store);
    expect(clip.keyframes!.speed).toEqual([{ at: 0, value: 1 }, { at: 29, value: 16 }, { at: 30, value: 3 }]);
    expect(clip.duration).toBeLessThan(30);
    expect(clip.duration).toBeGreaterThan(8);
    // One change, one undo.
    store.getState().undo();
    expect(c1(store)).toMatchObject({ duration: 30, keyframes: { speed: UP } });
  });

  it("takes the last keyframe off with the diamond, leaving the speed it had there as the clip's one speed", () => {
    const store = show(withClip({ keyframes: { speed: [{ at: 0, value: 2 }] } }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Speed keyframe" }));
    expect(c1(store)).toMatchObject({ speed: 2, keyframes: { speed: [] } });
    expect(screen.queryByText(KEYED_HINT)).toBeNull();
  });

  it("only plays forward: Reverse waits until the ramp is removed, and says so", () => {
    const store = show(withClip({ keyframes: { speed: UP } }));
    expect((screen.getByRole("button", { name: "Reverse" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("A clip whose speed changes only plays forward. Remove the ramp to reverse it.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove ramp" }));
    // 60 frames of footage at its own speed again: 60 frames long.
    expect(c1(store)).toMatchObject({ duration: 60, speed: 1, keyframes: { speed: [] } });
    expect(findClip(store.getState().doc, "c2")!.clip.start).toBe(60); // what follows moved to fit
    expect(store.getState().queue.at(-1)).toMatchObject({ label: "speed ramp" });
    expect((screen.getByRole("button", { name: "Reverse" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Remove ramp" })).toBeNull();
  });

  it("has no diamond on a clip that plays backward or holds a frame, and one on a sound", () => {
    show(withClip({ in: 29, speed: -1 }));
    expect(screen.queryByRole("button", { name: /Speed keyframe/ })).toBeNull();
    cleanup();
    show(withClip({ speed: 0 }));
    expect(screen.queryByRole("button", { name: /Speed keyframe/ })).toBeNull();
    cleanup();
    const d = sampleDoc();
    d.tracks[3].clips = [video("m1", 0, 60, { type: "audio" })];
    const store = show(d, { select: "m1" });
    fireEvent.click(screen.getByRole("button", { name: "Add Speed keyframe" }));
    expect(findClip(store.getState().doc, "m1")!.clip.keyframes).toEqual({ speed: [{ at: 0, value: 1 }] });
  });

  it("cannot be changed by a viewer", () => {
    const store = show(withClip({ keyframes: { speed: UP } }), { canEdit: false });
    expect((screen.getByRole("button", { name: "Remove ramp" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Remove Speed keyframe" }) as HTMLButtonElement).disabled).toBe(true);
    expect(field().disabled).toBe(true);
    expect(c1(store).keyframes!.speed).toEqual(UP);
  });
});
