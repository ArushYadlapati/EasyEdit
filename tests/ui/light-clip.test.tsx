// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { EffectsPanel } from "@/components/editor/effects-panel";
import { Inspector } from "@/components/editor/inspector";
import { ClipView } from "@/components/editor/timeline/clip-view";
import { findClip } from "@/lib/editor/store";
import type { EditorStore } from "@/lib/editor/store";
import { applyOps, newLightClip, prepareOps, type Clip, type LightClip, type TimelineDoc } from "@/lib/timeline";
import { makeStore, sampleDoc } from "../editor/fixtures";
import { act, fireEvent, render, screen } from "../helpers/dom";
import { openEverySection } from "../helpers/folds";
import { installTimelineStubs, renderTimeline } from "../helpers/timeline-harness";

// A light clip in the editor as it stands: named for its kind, with the sections every placed clip has.

beforeEach(openEverySection);

const flare = (extra: Partial<LightClip> = {}): Clip => ({ id: "l1", ...newLightClip("flare", { start: 0, duration: 60, seed: 3 }), ...extra });
// The sample project with an overlay track o1 over its video track, and a light on it.
function lit(clip: Clip = flare()): TimelineDoc {
  return applyOps(sampleDoc(), prepareOps([{ op: "add_track", track: { id: "o1", kind: "overlay", name: "Overlay 1" }, index: 1 }, { op: "add_clip", trackId: "o1", clip }])).doc;
}
const light = (store: EditorStore) => findClip(store.getState().doc, "l1")!.clip as LightClip;
function inspect(canEdit = true) {
  const store = makeStore({ doc: lit(), canEdit });
  store.getState().select(["l1"]);
  const view = render(<EditorProvider store={store}><Inspector /></EditorProvider>);
  const controls = [...view.container.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>("[data-edit-control]")];
  // A field is named by its label; a button by its own words; a switch, which has none, by its label.
  const names = controls.map((control) => {
    const label = control.labels?.[0];
    const words = control.tagName === "BUTTON" ? control.textContent || label?.textContent : label?.querySelector("span")?.textContent;
    return `${control.getAttribute("role") ?? control.tagName.toLowerCase()} ${control.getAttribute("aria-label") ?? words}`;
  });
  return { store, controls, names };
}

it("the inspector shows what the light is first, then its place, its timing and its blend, with no width or height", () => {
  const { names } = inspect();
  expect(screen.getAllByRole("button", { expanded: true }).map((heading) => heading.textContent)).toEqual(["Light", "Position", "Timing", "Blend"]);
  expect(names).toEqual([
    "button Shuffle", "select Kind", "input Color", "input Color hex", "switch Two colors", "input Second color", "input Second color hex",
    "input Size", "input Amount", "input Speed", "input Direction",
    "input X", "button Add X keyframe", "input Y", "button Add Y keyframe",
    "input Scale", "button Add Scale keyframe", "input Rotation", "button Add Rotation keyframe", "input Opacity", "button Add Opacity keyframe",
    "input Start", "input Length", "select Blend mode",
  ]);
  expect((screen.getByLabelText("Blend mode") as HTMLSelectElement).value).toBe("screen");
});

it("the Light section lists the eight kinds, shows this one, and says what it is", () => {
  inspect();
  const kind = screen.getByLabelText("Kind") as HTMLSelectElement;
  expect([...kind.options].map((option) => [option.value, option.textContent])).toEqual([
    ["flare", "Lens flare"], ["leak", "Light leak"], ["rays", "Light rays"], ["dust", "Dust"], ["sparks", "Sparks"], ["embers", "Embers"], ["snow", "Snow"], ["bokeh", "Bokeh"],
  ]);
  expect(kind.value).toBe("flare");
  expect(screen.getByText("A bright source with a streak and soft rings across the frame. Drag its box on the preview to move the source.")).toBeTruthy();
  expect([(screen.getByLabelText("Size") as HTMLInputElement).value, (screen.getByLabelText("Amount") as HTMLInputElement).value, (screen.getByLabelText("Speed") as HTMLInputElement).value, (screen.getByLabelText("Direction") as HTMLInputElement).value]).toEqual(["100", "50", "100", "0"]);
  expect((screen.getByLabelText("Color hex") as HTMLInputElement).value).toBe("#ffe2b8");
  expect((screen.getByLabelText("Second color hex") as HTMLInputElement).value).toBe("#7fb4ff");
});

it("its fields change the light", () => {
  const { store } = inspect();
  const scale = screen.getByLabelText("Scale");
  fireEvent.change(scale, { target: { value: "150" } });
  fireEvent.blur(scale);
  fireEvent.change(screen.getByLabelText("Blend mode"), { target: { value: "add" } });
  expect(findClip(store.getState().doc, "l1")!.clip).toMatchObject({ type: "light", blend: "add", transform: { scale: 1.5 } });
});

it("Size, Amount, Speed and Direction are typed in percent and degrees, each one change to undo", () => {
  const { store } = inspect();
  for (const [label, value] of [["Size", "250"], ["Amount", "80"], ["Speed", "50"], ["Direction", "-30"]] as const) {
    const field = screen.getByLabelText(label);
    fireEvent.change(field, { target: { value } });
    fireEvent.blur(field);
  }
  expect(light(store)).toMatchObject({ size: 2.5, density: 0.8, speed: 0.5, angle: -30 });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["light change", "light change", "light change", "light change"]);
  // A value past what a light takes stops at the end of its range.
  const amount = screen.getByLabelText("Amount");
  fireEvent.change(amount, { target: { value: "400" } });
  fireEvent.blur(amount);
  expect(light(store).density).toBe(1);
  store.getState().undo();
  expect(light(store).density).toBe(0.8);
});

it("Kind makes it another light at once: its colours and place follow, and its hint", () => {
  const { store } = inspect();
  fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "snow" } });
  expect(light(store)).toMatchObject({ light: "snow", color: "#ffffff", color2: null, transform: { x: 0.5, y: 0.5 } });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["light change"]);
  expect(screen.getByText("Falling flakes, near and far. Direction turns the way they fall.")).toBeTruthy();
  // Snow starts with one colour, so its second colour's field is gone until Two colors is on.
  expect(screen.queryByLabelText("Second color")).toBeNull();
  store.getState().undo();
  expect(light(store)).toMatchObject({ light: "flare", color: "#ffe2b8", color2: "#7fb4ff", transform: { x: 0.28, y: 0.3 } });
});

it("Two colors takes the second colour away and gives one back; each colour is typed as a hex", () => {
  const { store } = inspect();
  const two = () => screen.getByRole("switch", { name: "Two colors" });
  expect(two().getAttribute("aria-checked")).toBe("true");
  fireEvent.click(two());
  expect(light(store).color2).toBeNull();
  expect(two().getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByLabelText("Second color hex")).toBeNull();
  fireEvent.click(two());
  expect(light(store).color2).toBe("#7fb4ff"); // a flare's own second colour
  const hex = screen.getByLabelText("Second color hex");
  fireEvent.change(hex, { target: { value: "#00ff88" } });
  fireEvent.blur(hex);
  const first = screen.getByLabelText("Color hex");
  fireEvent.change(first, { target: { value: "#ff0000" } });
  fireEvent.blur(first);
  expect(light(store)).toMatchObject({ color: "#ff0000", color2: "#00ff88" });
});

it("emptying the Second color hex box to type another keeps the box under the hand and the second colour on", () => {
  const { store } = inspect();
  const hex = screen.getByLabelText("Second color hex") as HTMLInputElement;
  hex.focus();
  fireEvent.change(hex, { target: { value: "" } });
  expect(hex.isConnected).toBe(true);
  expect(document.activeElement).toBe(hex);
  expect(screen.getByRole("switch", { name: "Two colors" }).getAttribute("aria-checked")).toBe("true");
  expect(store.getState().queue).toEqual([]);
  fireEvent.change(hex, { target: { value: "#22aaff" } });
  fireEvent.blur(hex);
  expect(light(store).color2).toBe("#22aaff");
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["light change"]);
});

it("Shuffle scatters it another way and changes nothing else", () => {
  const { store } = inspect();
  const before = light(store);
  fireEvent.click(screen.getByRole("button", { name: "Shuffle" }));
  const after = light(store);
  expect(after.seed).not.toBe(before.seed);
  expect({ ...after, seed: before.seed }).toEqual(before);
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["shuffle light"]);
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

it("the Effects tab gives it a way in and a way out, every kind but a crossfade and a push", () => {
  const store = makeStore({ doc: lit() });
  store.getState().select(["l1"]);
  render(<EditorProvider store={store}><EffectsPanel /></EditorProvider>);
  expect(screen.getByText("Transitions")).toBeTruthy();
  const way = (side: "in" | "out") => screen.getByLabelText(`Transition ${side}`) as HTMLSelectElement;
  const kinds = ["None", "Fade", "Slide", "Zoom", "Whip", "Dip to color", "Spin", "Blur", "Flash", "Wipe", "Iris", "Custom"];
  expect([...way("in").options].map((option) => option.textContent)).toEqual(kinds);
  expect([...way("out").options].map((option) => option.textContent)).toEqual(kinds);
  fireEvent.change(way("in"), { target: { value: "fade" } });
  fireEvent.change(way("out"), { target: { value: "slide" } });
  expect(light(store)).toMatchObject({ transitionIn: { kind: "fade", frames: 15 }, transitionOut: { kind: "slide", frames: 15, direction: "left" } });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["transition", "transition"]);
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

describe("a light clip's swatch on the timeline", () => {
  installTimelineStubs();
  const swatch = (clip: HTMLElement) => clip.querySelector<HTMLElement>("[data-clip-sample]");
  const glow = (clip: HTMLElement) => (swatch(clip)!.firstElementChild as HTMLElement).style.backgroundImage;

  it("a clip wide enough shows a soft dot of its two colours before its name, and a narrow one only its name", () => {
    const { st, clip } = renderTimeline(makeStore({ doc: lit() }));
    act(() => st().setZoom(4)); // two seconds are 240 px
    const sample = clip("l1").firstElementChild as HTMLElement;
    expect(sample.hasAttribute("data-clip-sample")).toBe(true);
    expect(sample.getAttribute("aria-hidden")).toBe("true");
    expect(sample.className).toContain("bg-ed-bg");
    expect(glow(clip("l1"))).toBe("radial-gradient(circle, #ffe2b8 0 22%, #7fb4ff 48%, transparent 72%)");
    expect(sample.nextElementSibling!.textContent).toBe("Lens flare");
    act(() => st().setZoom(1.9)); // 114 px: the swatch goes, the name stays
    expect(swatch(clip("l1"))).toBeNull();
    expect(clip("l1").textContent).toBe("Lens flare");
  });

  it("a colour change redraws it, and a light of one colour is a dot of that colour alone", () => {
    const { st, clip } = renderTimeline(makeStore({ doc: lit() }));
    act(() => st().setZoom(4));
    act(() => void st().edit([{ op: "update_clip", clipId: "l1", patch: { color: "#ff0000" } }], "light change"));
    expect(glow(clip("l1"))).toBe("radial-gradient(circle, #ff0000 0 22%, #7fb4ff 48%, transparent 72%)");
    act(() => void st().edit([{ op: "update_clip", clipId: "l1", patch: { color2: null } }], "light change"));
    expect(glow(clip("l1"))).toBe("radial-gradient(circle, #ff0000 0 22%, transparent 72%)");
  });

  it("a kind change renames the clip", () => {
    const { st, clip } = renderTimeline(makeStore({ doc: lit() }));
    act(() => st().setZoom(4));
    act(() => void st().edit([{ op: "update_clip", clipId: "l1", patch: { light: "bokeh" } }], "light change"));
    expect(clip("l1").textContent).toBe("Bokeh");
    expect(clip("l1").getAttribute("aria-label")).toBe("Bokeh, 0:00:00 to 0:02:00");
  });
});
