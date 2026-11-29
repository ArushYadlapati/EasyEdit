import type { StockKeys } from "./config";
import { isOpenverseFile, isOpenverseId, openverseDetailUrl, OPENVERSE_PAGES, openversePicture, openverseSearchUrl, readOpenverseAudio, readOpenverseImage, readOpenverseSearch } from "./openverse";
import { isPexelsFile, pexelsDetailUrl, pexelsPicture, PEXELS_PAGES, pexelsSearchUrl, readPexelsOne, readPexelsSearch } from "./pexels";
import { isPixabayFile, isPixabayNumber, pixabayDetailUrl, pixabayPicture, PIXABAY_PAGES, pixabaySearchUrl, readPixabayOne, readPixabaySearch } from "./pixabay";
import { STOCK_SOURCES, type StockItem, type StockKind, type StockPage, type StockSource } from "./types";

// Every stock source behind one shape: which kinds it has, whether this server can use it, the request for a page of a
// search or for one result, and how its answers are read. Pure: nothing here fetches (search.ts does).

export type Ask = { url: string; init: RequestInit };
export type IdKind = "video" | "image" | "audio";
export type StockId = { source: StockSource; kind: IdKind; n: string };

// Openverse asks that a client say who it is.
const OPENVERSE_AGENT = "EasyEdit (https://easyedit.arush.dev)";
const openverseInit: RequestInit = { headers: { "user-agent": OPENVERSE_AGENT, accept: "application/json" } };

export type Provider = {
  source: StockSource;
  kinds: readonly StockKind[];
  pages: number; // how far its searches page
  on(keys: StockKeys): boolean;
  search(kind: StockKind, query: string, page: number, keys: StockKeys): Ask;
  read(kind: StockKind, body: unknown, page: number): StockPage;
  detail(id: StockId, keys: StockKeys): Ask | null; // null for an id it has no such result for
  readOne(id: StockId, body: unknown): StockItem | null;
  isFile(address: string): boolean; // a file or small picture of its that the server may fetch
  picture(thumb: string, width: number): string | null; // a small picture to look at, from a result's thumb
};

const NUMBER = /^[1-9]\d{0,14}$/;
const asVisual = (kind: StockKind | IdKind): "video" | "image" => (kind === "video" ? "video" : "image");

export const PROVIDERS: Record<StockSource, Provider> = {
  openverse: {
    source: "openverse",
    kinds: ["image", "music", "sound"],
    pages: OPENVERSE_PAGES,
    on: () => true,
    search: (kind, query, page) => ({ url: openverseSearchUrl(kind === "image" ? "image" : kind === "music" ? "music" : "sound", query, page), init: openverseInit }),
    read: (kind, body, page) => readOpenverseSearch(kind === "image" ? "image" : kind === "music" ? "music" : "sound", body, page),
    detail: (id) => ((id.kind === "image" || id.kind === "audio") && isOpenverseId(id.n) ? { url: openverseDetailUrl(id.kind, id.n), init: openverseInit } : null),
    readOne: (id, body) => (id.kind === "image" ? readOpenverseImage(body) : readOpenverseAudio(body)),
    isFile: isOpenverseFile,
    picture: (thumb) => openversePicture(thumb),
  },
  pixabay: {
    source: "pixabay",
    kinds: ["video", "image"],
    pages: PIXABAY_PAGES,
    on: (keys) => keys.pixabay !== null,
    search: (kind, query, page, keys) => ({ url: pixabaySearchUrl(asVisual(kind), query, page, keys.pixabay ?? ""), init: {} }),
    read: (kind, body, page) => readPixabaySearch(asVisual(kind), body, page),
    detail: (id, keys) => (id.kind !== "audio" && isPixabayNumber(id.n) && keys.pixabay ? { url: pixabayDetailUrl(id.kind, id.n, keys.pixabay), init: {} } : null),
    readOne: (id, body) => readPixabayOne(asVisual(id.kind), body),
    isFile: isPixabayFile,
    picture: (thumb) => pixabayPicture(thumb),
  },
  pexels: {
    source: "pexels",
    kinds: ["video", "image"],
    pages: PEXELS_PAGES,
    on: (keys) => keys.pexels !== null,
    search: (kind, query, page, keys) => ({ url: pexelsSearchUrl(asVisual(kind), query, page), init: { headers: { authorization: keys.pexels ?? "" } } }),
    read: (kind, body, page) => readPexelsSearch(asVisual(kind), body, page),
    detail: (id, keys) => (id.kind !== "audio" && NUMBER.test(id.n) && keys.pexels ? { url: pexelsDetailUrl(id.kind, id.n), init: { headers: { authorization: keys.pexels } } } : null),
    readOne: (id, body) => readPexelsOne(asVisual(id.kind), body),
    isFile: isPexelsFile,
    picture: pexelsPicture,
  },
};

// The sources this server can search for a kind, in the order the library lists them.
export const sourcesFor = (keys: StockKeys, kind: StockKind): StockSource[] => STOCK_SOURCES.filter((source) => PROVIDERS[source].kinds.includes(kind) && PROVIDERS[source].on(keys));

// The furthest page a search of these sources reaches.
export const lastPageOf = (sources: readonly StockSource[]): number => Math.max(0, ...sources.map((source) => PROVIDERS[source].pages));

const ID_KINDS = new Set<IdKind>(["video", "image", "audio"]);

// "<source>:<kind>:<n>", or one of the ids agents were given before every source was one library: "video:<n>" and
// "image:<n>" were Pexels', "audio:<uuid>" Openverse's. null for anything else.
export function parseStockId(id: string): StockId | null {
  const parts = id.split(":");
  if (parts.length === 3) {
    const [source, kind, n] = parts;
    if (!(STOCK_SOURCES as readonly string[]).includes(source) || !ID_KINDS.has(kind as IdKind) || !n) return null;
    return { source: source as StockSource, kind: kind as IdKind, n };
  }
  if (parts.length === 2) {
    const [kind, n] = parts;
    if ((kind === "video" || kind === "image") && NUMBER.test(n)) return { source: "pexels", kind, n };
    if (kind === "audio" && isOpenverseId(n)) return { source: "openverse", kind, n };
  }
  return null;
}

// Whether the server may fetch an address: a file or small picture on one of the sources' own servers.
export const isStockFile = (address: string): boolean => STOCK_SOURCES.some((source) => PROVIDERS[source].isFile(address));

// A small picture of a result to look at, `width` across where its source can size one.
export const pictureOf = (item: Pick<StockItem, "source" | "thumb">, width: number): string | null => (item.thumb ? PROVIDERS[item.source].picture(item.thumb, width) : null);

// Each source's results taken in turn, one from each, so no source fills the top; a result seen before is left out.
export function interleave(lists: readonly StockItem[][]): StockItem[] {
  const out: StockItem[] = [];
  const seen = new Set<string>();
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i++) {
    for (const list of lists) {
      const item = list[i];
      if (item && !seen.has(item.id)) {
        seen.add(item.id);
        out.push(item);
      }
    }
  }
  return out;
}
