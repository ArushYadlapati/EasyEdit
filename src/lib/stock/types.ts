// The stock library: free videos, photos, music and sound effects from every source this server can use, searched
// through this server (which holds the keys) and put into a space's own library by this server, for the editor and for
// an AI agent alike.

// What is searched for: one of the library's four tabs.
export type StockKind = "video" | "image" | "music" | "sound";
export const STOCK_KINDS = ["video", "image", "music", "sound"] as const;

// Where a result comes from. Openverse needs no key; Pixabay and Pexels need this server's key for them.
export type StockSource = "openverse" | "pixabay" | "pexels";
export const STOCK_SOURCES = ["openverse", "pixabay", "pexels"] as const;
export const SOURCE_NAMES: Record<StockSource, string> = { openverse: "Openverse", pixabay: "Pixabay", pexels: "Pexels" };

// One result. id is "<source>:<kind>:<n>" (kind video, image or audio), what it is added with. license: the licence as
// a person reads it ("CC0", "CC BY 4.0", "Public domain", "Pixabay", "Pexels"). credit: the line a CC BY licence asks
// for, null when none is needed. thumb: a small picture (videos and photos). preview: a file to listen to (audio).
// file: the file to fetch, checked to be https on the source's own file servers.
export type StockItem = {
  id: string;
  source: StockSource;
  kind: "video" | "image" | "audio";
  title: string;
  seconds: number | null;
  width: number | null;
  height: number | null;
  by: string;
  byUrl: string | null;
  license: string;
  credit: string | null;
  page: string | null; // its page where it came from
  thumb: string | null;
  preview: string | null;
  file: string;
  fileName: string;
};

export type StockPage = { items: StockItem[]; more: boolean };
// A page of a search, with the sources that were asked (the ones this server has for that kind, or the one picked).
export type StockResult = StockPage & { sources: StockSource[] };

// The names an AI agent's side used before every source was one library.
export type AgentStockItem = StockItem;
export type AgentStockKind = StockKind;
export const AGENT_STOCK_KINDS = STOCK_KINDS;
export type AgentStockPage = StockPage;

export const STOCK_QUERY_CHARS = 100;
export const STOCK_PAGES = 40; // how far a search can be paged, across every source

export const STOCK_MESSAGES = {
  failed: "Couldn't search the stock library. Try again.",
  busy: "The stock library is busy. Try again in a minute.",
  fileFailed: "Couldn't add that file. Try again, or pick another.",
  none: "Nothing found. Try other words.",
} as const;

// Why a tab has nothing to search on this server: the sources it needs have no key here.
export const NO_SOURCE: Record<StockKind, string> = {
  video: "Stock videos aren't set up on this server yet: they need a Pixabay key.",
  image: "Stock photos aren't set up on this server.",
  music: "Stock music isn't set up on this server.",
  sound: "Stock sound effects aren't set up on this server.",
};
