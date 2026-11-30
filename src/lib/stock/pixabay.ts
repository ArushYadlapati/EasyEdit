import { hostIn, httpsOn, isRecord, line, slug, text, whole } from "./read";
import type { StockItem, StockPage } from "./types";

// Pixabay's API, as far as the stock library uses it: photos and videos, safe search on. Its content needs no credit,
// but Pixabay asks that people are shown where results come from (the library says "Pixabay" on each), and that its
// files are downloaded rather than linked to for long: a file added goes into the space's own storage. Pure: nothing
// here fetches. The key is put in the address, as Pixabay asks; the address never leaves the server.

const API = "https://pixabay.com/api";
const FILE_HOSTS = new Set(["cdn.pixabay.com", "pixabay.com"]);
const SITE_HOSTS = new Set(["pixabay.com"]);
const VIDEO_LONG_SIDE = 1920; // the largest video file taken: the editor works at 1080p
export const PIXABAY_PAGE = 20;
export const PIXABAY_PAGES = 25; // Pixabay answers the first 500 results of a search
const VIDEO_SIZES = ["large", "medium", "small", "tiny"] as const;

export type PixabayKind = "video" | "image";
const onFiles = hostIn(FILE_HOSTS);
const onSite = hostIn(SITE_HOSTS);
const NUMBER = /^[1-9]\d{0,14}$/;
export const isPixabayNumber = (n: string) => NUMBER.test(n);

// The address of a search's page. Without words: what is popular there.
export function pixabaySearchUrl(kind: PixabayKind, query: string, page: number, key: string): string {
  const params = new URLSearchParams({ key, safesearch: "true", per_page: String(PIXABAY_PAGE), page: String(page) });
  const words = query.trim();
  if (words) params.set("q", words);
  if (kind === "image") params.set("image_type", "photo");
  return `${API}/${kind === "video" ? "videos/" : ""}?${params}`;
}

// The address of one photo or video, by its number at Pixabay.
export function pixabayDetailUrl(kind: PixabayKind, n: string, key: string): string {
  const params = new URLSearchParams({ key, id: n });
  return `${API}/${kind === "video" ? "videos/" : ""}?${params}`;
}

// A result's title: its first few tags, as Pixabay has no titles.
function titleOf(tags: string, kind: PixabayKind): string {
  const words = tags.split(",").map((tag) => line(tag, 30)).filter(Boolean).slice(0, 4).join(", ");
  return words || (kind === "video" ? "Untitled video" : "Untitled photo");
}

const userPage = (user: string, userId: number) => (user && userId ? httpsOn(`https://pixabay.com/users/${encodeURIComponent(user)}-${userId}/`, onSite) : null);

// The MP4 to take from a video's sizes: the largest whose long side is 1920 or less, else the smallest there is.
function pickVideoFile(videos: unknown): { url: string; width: number; height: number; thumb: string | null } | null {
  if (!isRecord(videos)) return null;
  const usable = VIDEO_SIZES.map((size) => (isRecord(videos[size]) ? videos[size] : null))
    .filter((v): v is Record<string, unknown> => v !== null)
    .map((v) => ({ url: httpsOn(v.url, onFiles), width: whole(v.width), height: whole(v.height), thumb: httpsOn(v.thumbnail, onFiles) }))
    .filter((v): v is { url: string; width: number; height: number; thumb: string | null } => v.url !== null && v.width > 0 && v.height > 0)
    .sort((a, b) => a.width * a.height - b.width * b.height);
  const fits = usable.filter((v) => Math.max(v.width, v.height) <= VIDEO_LONG_SIDE);
  return fits.at(-1) ?? usable[0] ?? null;
}

function videoOf(raw: unknown): StockItem | null {
  if (!isRecord(raw)) return null;
  const n = String(whole(raw.id));
  const file = pickVideoFile(raw.videos);
  if (n === "0" || !file) return null;
  // Any size's picture will do for the grid and the poster: they are the same frame.
  const sizes = isRecord(raw.videos) ? raw.videos : {};
  const thumb = file.thumb ?? VIDEO_SIZES.map((size) => (isRecord(sizes[size]) ? httpsOn(sizes[size].thumbnail, onFiles) : null)).find(Boolean) ?? null;
  if (!thumb) return null;
  const tags = text(raw.tags);
  const words = slug(tags.split(",").slice(0, 3).join(" "));
  return {
    id: `pixabay:video:${n}`,
    source: "pixabay",
    kind: "video",
    title: titleOf(tags, "video"),
    seconds: whole(raw.duration) || null,
    width: file.width,
    height: file.height,
    by: line(raw.user, 60) || "Pixabay",
    byUrl: userPage(text(raw.user), whole(raw.user_id)),
    license: "Pixabay",
    credit: null,
    page: httpsOn(raw.pageURL, onSite),
    thumb,
    preview: null,
    file: file.url,
    fileName: `${words ? `${words}-` : ""}pixabay-${n}.mp4`,
  };
}

function photoOf(raw: unknown): StockItem | null {
  if (!isRecord(raw)) return null;
  const n = String(whole(raw.id));
  const file = httpsOn(raw.largeImageURL, onFiles);
  const thumb = httpsOn(raw.webformatURL, onFiles) ?? httpsOn(raw.previewURL, onFiles);
  if (n === "0" || !file || !thumb || !/\.jpe?g$/i.test(new URL(file).pathname)) return null;
  const tags = text(raw.tags);
  const words = slug(tags.split(",").slice(0, 3).join(" "));
  return {
    id: `pixabay:image:${n}`,
    source: "pixabay",
    kind: "image",
    title: titleOf(tags, "image"),
    seconds: null,
    width: whole(raw.imageWidth) || null,
    height: whole(raw.imageHeight) || null,
    by: line(raw.user, 60) || "Pixabay",
    byUrl: userPage(text(raw.user), whole(raw.user_id)),
    license: "Pixabay",
    credit: null,
    page: httpsOn(raw.pageURL, onSite),
    thumb,
    preview: null,
    file,
    fileName: `${words ? `${words}-` : ""}pixabay-${n}.jpg`,
  };
}

export function readPixabaySearch(kind: PixabayKind, body: unknown, page: number): StockPage {
  if (!isRecord(body)) return { items: [], more: false };
  const items = (Array.isArray(body.hits) ? body.hits : []).map(kind === "video" ? videoOf : photoOf).filter((item): item is StockItem => item !== null);
  const total = whole(body.totalHits);
  return { items, more: page * PIXABAY_PAGE < total && page < PIXABAY_PAGES };
}

// One photo or video as Pixabay sends it by its number (a search answer of one), or null.
export function readPixabayOne(kind: PixabayKind, body: unknown): StockItem | null {
  const hits = isRecord(body) && Array.isArray(body.hits) ? body.hits : [];
  return hits.length > 0 ? (kind === "video" ? videoOf(hits[0]) : photoOf(hits[0])) : null;
}

export const isPixabayFile = (address: string): boolean => httpsOn(address, onFiles) !== null;
export const pixabayPicture = (address: string): string | null => httpsOn(address, onFiles);
