import { hostIn, httpsOn, isRecord, line, slug, text, whole } from "./read";
import type { StockItem, StockPage } from "./types";

// Pexels' API, as far as the stock library uses it: the address of a search, and its answer read into items. Pure:
// nothing here fetches. Every address an item carries is checked to be Pexels' own, over https. Pexels asks for no
// credit, so none is given.

const API = "https://api.pexels.com";
const FILE_HOSTS = new Set(["videos.pexels.com", "images.pexels.com"]);
const SITE_HOSTS = new Set(["www.pexels.com", "pexels.com"]);
const VIDEO_LONG_SIDE = 1920; // the largest video file taken: the editor works at 1080p
export const PEXELS_PAGE = 24;
export const PEXELS_PAGES = 40;

export type PexelsKind = "video" | "image";
const onFiles = hostIn(FILE_HOSTS);
const onSite = hostIn(SITE_HOSTS);

// The address of a search's page. Without words: what is popular now.
export function pexelsSearchUrl(kind: PexelsKind, query: string, page: number): string {
  const words = query.trim();
  const path = kind === "video" ? (words ? "/videos/search" : "/videos/popular") : words ? "/v1/search" : "/v1/curated";
  const params = new URLSearchParams({ per_page: String(PEXELS_PAGE), page: String(page) });
  if (words) params.set("query", words);
  return `${API}${path}?${params}`;
}

// The words in a Pexels page address, as "/video/close-up-of-a-board-6754822/" → "close-up-of-a-board".
function wordsOf(page: string | null, id: string): string {
  const last = page?.split("/").filter(Boolean).at(-1) ?? "";
  return slug(last.endsWith(`-${id}`) ? last.slice(0, -id.length - 1) : "");
}

// The MP4 to take from a video's files: the largest whose long side is 1920 or less, else the smallest there is.
function pickVideoFile(files: unknown): { link: string; width: number; height: number } | null {
  if (!Array.isArray(files)) return null;
  const usable = files
    .filter(isRecord)
    .filter((file) => file.file_type === "video/mp4")
    .map((file) => ({ link: httpsOn(file.link, onFiles), width: whole(file.width), height: whole(file.height) }))
    .filter((file): file is { link: string; width: number; height: number } => file.link !== null && file.width > 0 && file.height > 0)
    .sort((a, b) => a.width * a.height - b.width * b.height);
  const fits = usable.filter((file) => Math.max(file.width, file.height) <= VIDEO_LONG_SIDE);
  return fits.at(-1) ?? usable[0] ?? null;
}

const titleOf = (words: string, kind: PexelsKind) => words.replace(/-/g, " ").trim() || (kind === "video" ? "Untitled video" : "Untitled photo");

function videoOf(raw: unknown): StockItem | null {
  if (!isRecord(raw)) return null;
  const id = String(whole(raw.id));
  const file = pickVideoFile(raw.video_files);
  const thumb = httpsOn(raw.image, onFiles);
  if (id === "0" || !file || !thumb) return null;
  const user = isRecord(raw.user) ? raw.user : {};
  const page = httpsOn(raw.url, onSite);
  const words = wordsOf(page, id);
  return {
    id: `pexels:video:${id}`,
    source: "pexels",
    kind: "video",
    title: titleOf(words, "video"),
    seconds: whole(raw.duration) || null,
    width: file.width,
    height: file.height,
    by: line(text(user.name), 60) || "Pexels",
    byUrl: httpsOn(user.url, onSite),
    license: "Pexels",
    credit: null,
    page,
    thumb,
    preview: null,
    file: file.link,
    fileName: `${words ? `${words}-` : ""}pexels-${id}.mp4`,
  };
}

function photoOf(raw: unknown): StockItem | null {
  if (!isRecord(raw)) return null;
  const id = String(whole(raw.id));
  const src = isRecord(raw.src) ? raw.src : {};
  const file = httpsOn(src.large2x, onFiles) ?? httpsOn(src.original, onFiles);
  const thumb = httpsOn(src.medium, onFiles) ?? httpsOn(src.small, onFiles);
  if (id === "0" || !file || !thumb) return null;
  const page = httpsOn(raw.url, onSite);
  const words = wordsOf(page, id) || slug(text(raw.alt));
  return {
    id: `pexels:image:${id}`,
    source: "pexels",
    kind: "image",
    title: titleOf(words, "image"),
    seconds: null,
    width: whole(raw.width) || null,
    height: whole(raw.height) || null,
    by: line(text(raw.photographer), 60) || "Pexels",
    byUrl: httpsOn(raw.photographer_url, onSite),
    license: "Pexels",
    credit: null,
    page,
    thumb,
    preview: null,
    file,
    fileName: `${words ? `${words}-` : ""}pexels-${id}.jpg`,
  };
}

// A search's answer as items. Anything that is not what Pexels sends, or points anywhere but Pexels, is left out.
export function readPexelsSearch(kind: PexelsKind, body: unknown, page: number): StockPage {
  if (!isRecord(body)) return { items: [], more: false };
  const list = kind === "video" ? body.videos : body.photos;
  const items = (Array.isArray(list) ? list : []).map(kind === "video" ? videoOf : photoOf).filter((item): item is StockItem => item !== null);
  return { items, more: typeof body.next_page === "string" && body.next_page !== "" && page < PEXELS_PAGES };
}

// The address of one video or photo, by its number at Pexels.
export const pexelsDetailUrl = (kind: PexelsKind, n: string): string =>
  kind === "video" ? `${API}/videos/videos/${encodeURIComponent(n)}` : `${API}/v1/photos/${encodeURIComponent(n)}`;

// One video or photo as Pexels sends it alone, or null.
export const readPexelsOne = (kind: PexelsKind, body: unknown): StockItem | null => (kind === "video" ? videoOf(body) : photoOf(body));

// Whether an address is on Pexels' file servers.
export const isPexelsFile = (address: string): boolean => httpsOn(address, onFiles) !== null;

// A smaller copy of a picture on Pexels' image server, `width` pixels across (it resizes on request); its video
// pictures as they are. null when the address is not one of Pexels' pictures.
export function pexelsPicture(address: string, width: number): string | null {
  const checked = httpsOn(address, onFiles);
  if (!checked) return null;
  const url = new URL(checked);
  if (url.hostname !== "images.pexels.com") return checked;
  url.search = new URLSearchParams({ auto: "compress", cs: "tinysrgb", w: String(width) }).toString();
  return url.href;
}
