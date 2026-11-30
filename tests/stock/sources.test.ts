import { describe, expect, it, vi } from "vitest";
import { findStock, lastStockPage, stockById } from "@/lib/stock/agent";
import { stockKeys } from "@/lib/stock/config";
import { interleave, parseStockId, sourcesFor } from "@/lib/stock/sources";
import { STOCK_MESSAGES, type StockItem, type StockSource } from "@/lib/stock/types";

const NONE = { pixabay: null, pexels: null };
const ALL = { pixabay: "PIX", pexels: "PEX" };
const UUID = "e6f1e363-050d-4fcd-99c8-f9e13bd7b8f0";

const item = (source: StockSource, n: number): StockItem => ({
  id: `${source}:image:${n}`, source, kind: "image", title: "t", seconds: null, width: null, height: null, by: "b", byUrl: null,
  license: "CC0", credit: null, page: null, thumb: null, preview: null, file: "https://x/y.jpg", fileName: "y.jpg",
});

// Answers each source's search as its API would: n results each, numbered from `from`.
const pixabayPhoto = (n: number) => ({ id: n, pageURL: "https://pixabay.com/photos/x/", tags: "a, b", webformatURL: `https://pixabay.com/get/${n}_640.jpg`, largeImageURL: `https://pixabay.com/get/${n}_1280.jpg`, imageWidth: 10, imageHeight: 10, user: "u", user_id: 1 });
const pexelsPhoto = (n: number) => ({ id: n, url: `https://www.pexels.com/photo/x-${n}/`, photographer: "p", src: { large2x: `https://images.pexels.com/photos/${n}/a.jpeg`, medium: `https://images.pexels.com/photos/${n}/m.jpeg` } });
const openversePhoto = (n: number) => ({ id: `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`, title: "o", creator: "c", url: `https://live.staticflickr.com/1/${n}.jpg`, license: "cc0" });

function sources(over: Partial<Record<StockSource, (url: URL) => Response | Promise<Response>>> = {}) {
  const calls: string[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    calls.push(url.hostname);
    const source: StockSource = url.hostname === "api.openverse.org" ? "openverse" : url.hostname === "pixabay.com" ? "pixabay" : "pexels";
    if (over[source]) return over[source]!(url);
    if (source === "openverse") return Response.json({ page_count: 12, results: [openversePhoto(1), openversePhoto(2)] });
    if (source === "pixabay") return Response.json({ totalHits: 500, hits: [pixabayPhoto(1), pixabayPhoto(2), pixabayPhoto(3)] });
    return Response.json({ photos: [pexelsPhoto(1)], next_page: "x" });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

describe("which sources a server has", () => {
  it("reads the keys, and a source without its key is not searched; Openverse needs none", () => {
    expect(stockKeys({ PIXABAY_API_KEY: " p ", PEXELS_API_KEY: "" })).toEqual({ pixabay: "p", pexels: null });
    expect(sourcesFor(NONE, "image")).toEqual(["openverse"]);
    expect(sourcesFor(NONE, "video")).toEqual([]);
    expect(sourcesFor(ALL, "video")).toEqual(["pixabay", "pexels"]);
    expect(sourcesFor(ALL, "image")).toEqual(["openverse", "pixabay", "pexels"]);
    expect(sourcesFor(ALL, "music")).toEqual(["openverse"]);
    expect(sourcesFor(ALL, "sound")).toEqual(["openverse"]);
  });

  it("pages as far as the furthest source goes", () => {
    expect(lastStockPage(ALL, "image")).toBe(40);
    expect(lastStockPage(ALL, "image", "openverse")).toBe(12);
    expect(lastStockPage(NONE, "video")).toBe(0);
  });
});

describe("a stock id", () => {
  it("names its source, kind and number", () => {
    expect(parseStockId("pixabay:video:125")).toEqual({ source: "pixabay", kind: "video", n: "125" });
    expect(parseStockId(`openverse:image:${UUID}`)).toEqual({ source: "openverse", kind: "image", n: UUID });
  });
  it("still takes the ids agents were given before: Pexels' video:<n> and image:<n>, Openverse's audio:<uuid>", () => {
    expect(parseStockId("video:6754822")).toEqual({ source: "pexels", kind: "video", n: "6754822" });
    expect(parseStockId("image:1")).toEqual({ source: "pexels", kind: "image", n: "1" });
    expect(parseStockId(`audio:${UUID}`)).toEqual({ source: "openverse", kind: "audio", n: UUID });
  });
  it("is nothing else", () => {
    for (const bad of ["", "video", "video:x", "audio:1", "unsplash:image:1", "pixabay:music:1", "pixabay:video:", "a:b:c:d"]) expect(parseStockId(bad), bad).toBeNull();
  });
});

describe("results from several sources", () => {
  it("are taken in turn, one from each, so no source fills the top, and a repeat is left out", () => {
    const a = [item("openverse", 1), item("openverse", 2), item("openverse", 3)];
    const b = [item("pixabay", 1)];
    const c = [item("pexels", 1), item("pexels", 2)];
    expect(interleave([a, b, c]).map((x) => x.id)).toEqual([
      "openverse:image:1", "pixabay:image:1", "pexels:image:1", "openverse:image:2", "pexels:image:2", "openverse:image:3",
    ]);
    expect(interleave([a, [item("openverse", 1), item("pixabay", 1)]]).map((x) => x.id)).toEqual(["openverse:image:1", "openverse:image:2", "pixabay:image:1", "openverse:image:3"]);
  });
});

describe("a search", () => {
  it("asks every source the server has for the kind at once, and mixes their results", async () => {
    const { fetch, calls } = sources();
    const found = await findStock({ keys: ALL, fetch }, "image", "ocean", 1);
    expect(calls.sort()).toEqual(["api.openverse.org", "api.pexels.com", "pixabay.com"]);
    expect(found.ok && found.value.sources).toEqual(["openverse", "pixabay", "pexels"]);
    expect(found.ok && found.value.items.map((x) => x.source)).toEqual(["openverse", "pixabay", "pexels", "openverse", "pixabay", "pixabay"]);
    expect(found.ok && found.value.more).toBe(true);
  });

  it("asks only the source picked", async () => {
    const { fetch, calls } = sources();
    const found = await findStock({ keys: ALL, fetch }, "image", "", 1, "pixabay");
    expect(calls).toEqual(["pixabay.com"]);
    expect(found.ok && found.value.sources).toEqual(["pixabay"]);
    expect(await findStock({ keys: NONE, fetch }, "image", "", 1, "pixabay")).toEqual({ ok: false, message: "Pixabay has no photos on this server." });
  });

  it("leaves a failing source out of the page, and fails only when every one does", async () => {
    const down = () => new Response("", { status: 500 });
    const one = sources({ pixabay: down });
    const found = await findStock({ keys: ALL, fetch: one.fetch }, "image", "", 1);
    expect(found.ok && [...new Set(found.value.items.map((x) => x.source))]).toEqual(["openverse", "pexels"]);
    const busy = sources({ openverse: () => new Response("", { status: 429 }), pixabay: down, pexels: down });
    expect(await findStock({ keys: ALL, fetch: busy.fetch }, "image", "", 1)).toEqual({ ok: false, message: STOCK_MESSAGES.busy });
    const all = sources({ openverse: down, pixabay: down, pexels: down });
    expect(await findStock({ keys: ALL, fetch: all.fetch }, "image", "", 1)).toEqual({ ok: false, message: STOCK_MESSAGES.failed });
  });

  it("past a source's last page leaves it out; with no source for the kind there is nothing to ask", async () => {
    const { fetch, calls } = sources();
    await findStock({ keys: ALL, fetch }, "image", "", 20);
    // Openverse pages to 12, Pixabay to 25, Pexels to 40.
    expect(calls.sort()).toEqual(["api.pexels.com", "pixabay.com"]);
    const none = sources();
    expect(await findStock({ keys: NONE, fetch: none.fetch }, "video", "", 1)).toEqual({ ok: true, value: { sources: [], items: [], more: false } });
    expect(none.calls).toEqual([]);
  });
});

describe("a result by its id", () => {
  it("is read again at its source", async () => {
    const { fetch } = sources({ pixabay: (url) => Response.json(url.searchParams.get("id") === "7" ? { hits: [pixabayPhoto(7)] } : { hits: [] }) });
    expect(await stockById({ keys: ALL, fetch }, "pixabay:image:7")).toMatchObject({ ok: true, value: { id: "pixabay:image:7", file: "https://pixabay.com/get/7_1280.jpg" } });
    expect(await stockById({ keys: ALL, fetch }, "pixabay:image:8")).toEqual({ ok: false, message: "Stock item pixabay:image:8 is no longer there. Search again." });
  });

  it("is refused for a source the server has no key for, or an id that is not one", async () => {
    const { fetch, calls } = sources();
    expect(await stockById({ keys: NONE, fetch }, "pixabay:video:7")).toEqual({ ok: false, message: "Pixabay isn't set up on this server, so its stock can't be added. Search again." });
    expect((await stockById({ keys: ALL, fetch }, "pixabay:audio:7")).ok).toBe(false);
    expect((await stockById({ keys: ALL, fetch }, "nope")).ok).toBe(false);
    expect(calls).toEqual([]);
  });
});
