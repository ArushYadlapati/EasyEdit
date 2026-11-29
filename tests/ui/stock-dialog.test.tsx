// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StockDialog, type StockDeps } from "@/components/editor/media/stock-dialog";
import type { AssetView } from "@/lib/media/types";
import type { StockAdded, StockSearch } from "@/lib/stock/client";
import { NO_SOURCE, STOCK_MESSAGES, type StockItem, type StockKind, type StockSource } from "@/lib/stock/types";
import { act, cleanup, fireEvent, render, screen, within } from "../helpers/dom";

afterEach(cleanup);
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

const visual = (source: StockSource, n: string, kind: "video" | "image" = "video", by = "Ana"): StockItem => ({
  id: `${source}:${kind}:${n}`, source, kind, title: `clip ${n}`, seconds: kind === "video" ? 75 : null, width: 1280, height: 720, by, byUrl: `https://pixabay.com/users/${by}-1/`,
  license: source === "openverse" ? "CC BY 4.0" : source === "pixabay" ? "Pixabay" : "Pexels", credit: null, page: null,
  thumb: `https://cdn.pixabay.com/${n}.jpg`, preview: null, file: `https://cdn.pixabay.com/${n}.mp4`, fileName: `clip-${source}-${n}.mp4`,
});
const sound = (n: string, preview = true): StockItem => ({
  ...visual("openverse", n), id: `openverse:audio:${n}`, kind: "audio", title: `whoosh ${n}`, seconds: 3.2, width: null, height: null, thumb: null,
  license: "CC0", preview: preview ? `https://cdn.freesound.org/${n}.mp3` : null, file: `https://cdn.freesound.org/${n}.mp3`,
});
const flush = () => act(async () => {});
type Answer = (kind: StockKind, query: string, page: number, source: StockSource | null) => StockSearch;
const SOURCES: Record<StockKind, StockSource[]> = { video: ["pixabay", "pexels"], image: ["openverse", "pixabay", "pexels"], music: ["openverse"], sound: ["openverse"] };
const standard: Answer = (kind, _query, _page, source) => {
  if (kind === "music" || kind === "sound") return { ok: true, result: { sources: ["openverse"], items: [sound("1"), sound("2", false)], more: false } };
  const items = kind === "video" ? [visual("pixabay", "1"), visual("pexels", "2", "video", "Ben")] : [visual("openverse", "3", "image"), visual("pixabay", "4", "image")];
  return { ok: true, result: { sources: source ? [source] : SOURCES[kind], items: source ? items.filter((i) => i.source === source) : items, more: true } };
};

function show(answer: Answer = standard) {
  const search = vi.fn(async (kind: StockKind, query: string, page: number, source: StockSource | null) => answer(kind, query, page, source));
  const add = vi.fn<StockDeps["add"]>(async (item): Promise<StockAdded> => ({ ok: true, asset: { id: `asset-${item.id}` } as AssetView }));
  const onAdded = vi.fn<(asset: AssetView) => void>();
  const onClose = vi.fn();
  const view = render(<StockDialog open spaceId="s1" onClose={onClose} onAdded={onAdded} deps={{ search, add }} />);
  const asked = () => search.mock.calls.map(([kind, query, page, source]) => [kind, query, page, source]);
  const tiles = () => screen.queryAllByRole("listitem");
  const sourceMenu = () => screen.getByRole("combobox", { name: "Source" }) as HTMLSelectElement;
  return { search, add, onAdded, onClose, asked, tiles, sourceMenu, view };
}

it("has a tab for each kind, and opens on videos from every source, each tile saying where it's from", async () => {
  const { asked, tiles } = show();
  expect(screen.getByRole("status").textContent).toBe("Searching…");
  await flush();
  expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Videos", "Photos", "Music", "Sound effects"]);
  expect(asked()).toEqual([["video", "", 1, null]]);
  expect(screen.getByRole("status").textContent).toBe("Popular now");
  expect(tiles()).toHaveLength(2);
  expect(tiles()[0].textContent).toContain("1:15");
  expect(tiles()[0].textContent).toContain("Pixabay");
  expect(tiles()[1].textContent).toContain("Pexels");
  expect(within(tiles()[1]).getByRole("link", { name: "Ben" }).getAttribute("rel")).toBe("noreferrer noopener");
  expect(tiles()[0].querySelector("img")!.getAttribute("referrerpolicy")).toBe("no-referrer");
});

it("says the licence beside the source when it is not the source's own", async () => {
  const { tiles } = show();
  await flush();
  fireEvent.click(screen.getByRole("radio", { name: "Photos" }));
  await flush();
  expect(tiles()[0].textContent).toContain("Openverse · CC BY 4.0");
});

it("searches for the words sent, in the tab picked", async () => {
  const { asked } = show();
  await flush();
  fireEvent.change(screen.getByRole("textbox", { name: "Search the stock library" }), { target: { value: " robot arm " } });
  expect(asked()).toHaveLength(1); // typing alone asks nothing
  fireEvent.submit(screen.getByRole("search"));
  await flush();
  expect(asked()[1]).toEqual(["video", "robot arm", 1, null]);
  expect(screen.getByRole("status").textContent).toBe("Results for “robot arm”");
  fireEvent.click(screen.getByRole("radio", { name: "Music" }));
  await flush();
  expect(asked()[2]).toEqual(["music", "robot arm", 1, null]);
});

it("Source narrows to one of the tab's sources, and All sources mixes them again", async () => {
  const { asked, tiles, sourceMenu } = show();
  await flush();
  expect([...sourceMenu().options].map((o) => o.textContent)).toEqual(["All sources", "Pixabay", "Pexels"]);
  fireEvent.change(sourceMenu(), { target: { value: "pexels" } });
  await flush();
  expect(asked()[1]).toEqual(["video", "", 1, "pexels"]);
  expect(tiles()).toHaveLength(1);
  // The menu still offers every source of the tab.
  expect([...sourceMenu().options].map((o) => o.value)).toEqual(["all", "pixabay", "pexels"]);
  fireEvent.change(sourceMenu(), { target: { value: "all" } });
  await flush();
  expect(asked()[2]).toEqual(["video", "", 1, null]);
  // A new tab starts from all its sources; one with a single source has nothing to pick.
  fireEvent.click(screen.getByRole("radio", { name: "Sound effects" }));
  await flush();
  expect(asked()[3]).toEqual(["sound", "", 1, null]);
  expect(sourceMenu().disabled).toBe(true);
});

it("a tab whose sources this server has no key for says so", async () => {
  show((kind) => ({ ok: true, result: { sources: kind === "video" ? [] : ["openverse"], items: [], more: false } }));
  await flush();
  expect(screen.getByRole("status").textContent).toBe(NO_SOURCE.video);
  expect(screen.queryAllByRole("listitem")).toHaveLength(0);
});

it("music and sound effects are a list to listen to, with their length", async () => {
  const { tiles } = show();
  await flush();
  fireEvent.click(screen.getByRole("radio", { name: "Sound effects" }));
  await flush();
  expect(tiles()).toHaveLength(2);
  expect(tiles()[0].textContent).toContain("whoosh 1");
  expect(tiles()[0].textContent).toContain("0:03");
  expect(tiles()[0].textContent).toContain("Openverse · CC0");
  const listen = within(tiles()[0]).getByRole("button", { name: "Listen to “whoosh 1”" });
  fireEvent.click(listen);
  expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  expect(document.querySelector("audio")!.getAttribute("src")).toBe("https://cdn.freesound.org/1.mp3");
  fireEvent.click(within(tiles()[0]).getByRole("button", { name: "Stop “whoosh 1”" }));
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  // One with nothing to listen to has no button.
  expect(within(tiles()[1]).queryByRole("button", { name: /Listen/ })).toBeNull();
});

it("Show more adds the next page under the first, without repeats", async () => {
  const { asked, tiles } = show((kind, _q, page) => ({ ok: true, result: { sources: ["pixabay"], items: page === 1 ? [visual("pixabay", "1"), visual("pixabay", "2")] : [visual("pixabay", "2"), visual("pixabay", "3")], more: page === 1 } }));
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  await flush();
  expect(asked()[1]).toEqual(["video", "", 2, null]);
  expect(tiles()).toHaveLength(3);
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
});

it("Add has the server add it to the space and hands the new entry over; the dialog stays open for the next", async () => {
  const { add, onAdded, onClose } = show();
  await flush();
  const button = screen.getByRole("button", { name: "Add the video “clip 2” by Ben to the library" }) as HTMLButtonElement;
  fireEvent.click(button);
  expect(button.textContent).toBe("Adding…");
  await flush();
  expect(add.mock.calls[0][0]).toMatchObject({ id: "pexels:video:2" });
  expect(onAdded.mock.calls.map(([asset]) => asset.id)).toEqual(["asset-pexels:video:2"]);
  expect([button.textContent, button.disabled]).toEqual(["Added", true]);
  expect(onClose).not.toHaveBeenCalled();
});

it("says why when a file can't be added, and lets it be tried again", async () => {
  const { add, onAdded } = show();
  add.mockResolvedValueOnce({ ok: false, message: "This space has no storage connected." });
  await flush();
  const button = screen.getByRole("button", { name: "Add the video “clip 1” by Ana to the library" }) as HTMLButtonElement;
  fireEvent.click(button);
  await flush();
  expect(screen.getByRole("alert").textContent).toBe("This space has no storage connected.");
  expect([button.textContent, button.disabled, onAdded.mock.calls.length]).toEqual(["Try again", false, 0]);
  fireEvent.click(button);
  await flush();
  expect(onAdded).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("says so when nothing is found, and when the search fails", async () => {
  const none = show(() => ({ ok: true, result: { sources: ["pixabay"], items: [], more: false } }));
  await flush();
  expect(screen.getByRole("status").textContent).toBe(STOCK_MESSAGES.none);
  none.view.unmount();
  show(() => ({ ok: false, message: STOCK_MESSAGES.busy }));
  await flush();
  expect(screen.getByRole("status").textContent).toBe(STOCK_MESSAGES.busy);
});
