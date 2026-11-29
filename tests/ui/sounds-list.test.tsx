// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorProvider } from "@/components/editor/context";
import { LeftPanel } from "@/components/editor/left-panel";
import { MediaProvider, type MediaServices } from "@/components/editor/media/media-context";
import { ContextMenuProvider } from "@/components/ui/context-menu";
import { BUILT_IN_SOUNDS, SOUND_GROUPS, builtInAssets, isBuiltInSound } from "@/lib/audio/sfx-catalogue";
import { findClip } from "@/lib/editor/store";
import { createLibraryStore } from "@/lib/media/library-store";
import { makeStore } from "../editor/fixtures";
import { act, fireEvent, render, screen, within } from "../helpers/dom";
import { pretendMediaServices } from "../helpers/media-services";

// The player the list makes for a sound, stood in for: it notes what it was told and plays nothing.
class FakeAudio {
  static made: FakeAudio[] = [];
  paused = true;
  onended: (() => void) | null = null;
  constructor(public src: string) {
    FakeAudio.made.push(this);
  }
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}

let revoked: string[] = [];

beforeEach(() => {
  FakeAudio.made = [];
  revoked = [];
  vi.stubGlobal("Audio", FakeAudio);
  let made = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:sound-${++made}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void revoked.push(url));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// The left panel with its Built-in tab open, in an editor whose library has the built-in sounds and whose files
// answer each one's id with a file. asked: the ids the files were asked for.
function setup(canEdit = true) {
  const store = makeStore({ canEdit });
  const asked: string[] = [];
  const pretend = pretendMediaServices([]);
  const library = createLibraryStore({ api: {} as never, builtIn: { assets: builtInAssets(), has: isBuiltInSound } });
  library.setState({ loaded: true });
  const services: MediaServices = {
    ...pretend,
    library,
    files: {
      async get(fileId) {
        asked.push(fileId);
        return isBuiltInSound(fileId) ? { ok: true, blob: new Blob([fileId], { type: "audio/wav" }) } : { ok: false, problem: "missing" };
      },
      put: async () => {},
    },
  };
  const view = render(
    <EditorProvider store={store}>
      <MediaProvider services={services}>
        <ContextMenuProvider>
          <LeftPanel />
        </ContextMenuProvider>
      </MediaProvider>
    </EditorProvider>,
  );
  fireEvent.click(screen.getByRole("tab", { name: "Built-in" }));
  return { store, asked, view };
}

const sounds = () => screen.getByRole("region", { name: "Sounds" });
const button = (name: string) => within(sounds()).getByRole("button", { name }) as HTMLButtonElement;
// Lets a file that was asked for arrive.
const settle = () => act(async () => {});
const audioClips = (store: ReturnType<typeof makeStore>) => store.getState().doc.tracks.flatMap((t) => (t.kind === "audio" ? t.clips.map((clip) => ({ track: t.id, clip })) : []));

it("lists the whole kit under Sounds, in its groups, each sound with its length", () => {
  setup();
  expect(within(sounds()).getByRole("heading", { name: "Sounds" })).toBeTruthy();
  expect(within(sounds()).getByText("Each one adds at the playhead, on an audio track with room. Play it first to hear it.")).toBeTruthy();
  expect(within(sounds()).getAllByRole("group").map((group) => group.getAttribute("aria-label"))).toEqual(SOUND_GROUPS.map((group) => group.name));
  const whooshes = within(sounds()).getByRole("group", { name: "Whooshes" });
  expect(within(whooshes).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
    "Play Whoosh, short", "Add Whoosh, short", "Play Whoosh, long", "Add Whoosh, long", "Play Whoosh, deep", "Add Whoosh, deep", "Play Swish", "Add Swish",
  ]);
  expect(within(sounds()).getAllByRole("button", { name: /^Add / })).toHaveLength(BUILT_IN_SOUNDS.length);
  expect(button("Add Whoosh, short").textContent).toBe("Whoosh, short0.5 s");
  expect(button("Add Drone, dark").textContent).toBe("Drone, dark8 s");
  expect(button("Add Swish").textContent).toBe("Swish0.25 s");
});

it("a sound's button adds it at the playhead on an audio track with room and selects it, in one step to undo", () => {
  const { store } = setup();
  store.getState().seek(15);
  fireEvent.click(button("Add Impact, deep"));
  const [id] = store.getState().selection.clipIds;
  // The sample project's one audio track is empty, so the sound goes there, for all of its 2.8 seconds.
  expect(findClip(store.getState().doc, id)).toMatchObject({ track: { id: "a1" }, clip: { type: "audio", assetId: "sfx:impact-deep", start: 15, duration: 84, in: 0, speed: 1, volume: 1 } });
  expect(store.getState().queue.map((edit) => edit.label)).toEqual(["add media"]);
  store.getState().undo();
  expect(findClip(store.getState().doc, id)).toBeNull();
});

it("a second sound at the same moment gets a track of its own", () => {
  const { store } = setup();
  fireEvent.click(button("Add Boom"));
  fireEvent.click(button("Add Whoosh, short"));
  expect(audioClips(store).map(({ track, clip }) => [track === "a1", (clip as { assetId: string }).assetId, clip.start])).toEqual([[true, "sfx:boom", 0], [false, "sfx:whoosh-short", 0]]);
  expect(store.getState().doc.tracks.filter((t) => t.kind === "audio").map((t) => t.name)).toEqual(["Audio 1", "Audio 2"]);
});

it("plays a sound from the file the editor makes for it, and a second press stops it", async () => {
  const { asked } = setup();
  fireEvent.click(button("Play Boom"));
  await settle();
  expect(asked).toEqual(["sfx:boom"]);
  expect(FakeAudio.made.map((player) => [player.src, player.paused])).toEqual([["blob:sound-1", false]]);
  // While it plays, the button says so and stops it.
  expect(button("Stop Boom").getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(button("Stop Boom"));
  expect(FakeAudio.made[0].paused).toBe(true);
  expect(revoked).toEqual(["blob:sound-1"]);
  expect(button("Play Boom").getAttribute("aria-pressed")).toBe("false");
});

it("playing another sound stops the one that was playing", async () => {
  setup();
  fireEvent.click(button("Play Boom"));
  await settle();
  fireEvent.click(button("Play Tick"));
  await settle();
  expect(FakeAudio.made.map((player) => player.paused)).toEqual([true, false]);
  expect(revoked).toEqual(["blob:sound-1"]);
  expect(within(sounds()).getAllByRole("button", { name: /^Stop / }).map((b) => b.getAttribute("aria-label"))).toEqual(["Stop Tick"]);
});

it("a sound that plays to its end gives its button back, and its file is let go", async () => {
  setup();
  fireEvent.click(button("Play Tick"));
  await settle();
  act(() => FakeAudio.made[0].onended?.());
  expect(button("Play Tick")).toBeTruthy();
  expect(within(sounds()).queryByRole("button", { name: /^Stop / })).toBeNull();
  expect(revoked).toEqual(["blob:sound-1"]);
});

it("a press that is taken back before the file arrives plays nothing", async () => {
  setup();
  fireEvent.click(button("Play Boom"));
  fireEvent.click(button("Stop Boom"));
  await settle();
  expect(FakeAudio.made).toEqual([]);
  expect(button("Play Boom")).toBeTruthy();
});

it("leaving the tab stops what is playing", async () => {
  const { view } = setup();
  fireEvent.click(button("Play Drone, dark"));
  await settle();
  view.unmount();
  expect(FakeAudio.made[0].paused).toBe(true);
  expect(revoked).toEqual(["blob:sound-1"]);
});

it("every button that adds is an edit control, and no button that plays is one", () => {
  setup();
  for (const b of within(sounds()).getAllByRole("button")) {
    expect(b.hasAttribute("data-edit-control"), b.getAttribute("aria-label")!).toBe(b.getAttribute("aria-label")!.startsWith("Add "));
    expect(b.tagName).toBe("BUTTON");
  }
});

it("a viewer can play a sound but not add one", async () => {
  const { store } = setup(false);
  expect(button("Add Boom").disabled).toBe(true);
  fireEvent.click(button("Add Boom"));
  expect(store.getState().queue).toEqual([]);
  expect(audioClips(store)).toEqual([]);
  expect(button("Play Boom").disabled).toBe(false);
  fireEvent.click(button("Play Boom"));
  await settle();
  expect(FakeAudio.made).toHaveLength(1);
});
