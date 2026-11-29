import { ccLicense, httpsOn, isRecord, line, slug, text, whole } from "./read";
import type { StockItem, StockPage } from "./types";

// Openverse's search, as far as the stock library uses it: photos (from Flickr, Wikimedia Commons and StockSnap),
// music (Jamendo's catalogue) and sound effects (Freesound's), under licences that allow use in a video that is sold
// or changed: CC0, CC BY and the public domain (read.ts ccLicense says why). It needs no key. Pure: nothing here
// fetches. Every address an item carries is checked to be https on the source's own file servers.

const API = "https://api.openverse.org/v1";
const LICENSES = "cc0,by,pdm";
export const OPENVERSE_PAGE = 20; // the most Openverse gives a request without a key
export const OPENVERSE_PAGES = 12; // and how far it pages: 240 results
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Where each kind's files may be fetched from. Photos are searched only at the sources whose files are on these hosts.
const PHOTO_SOURCES = "flickr,wikimedia,stocksnap";
const PHOTO_FILES = new Set(["live.staticflickr.com", "upload.wikimedia.org", "cdn.stocksnap.io"]);
const FREESOUND_FILES = "cdn.freesound.org";
const JAMENDO_FILES = /^(?:[a-z0-9-]+\.)?storage\.jamendo\.com$/;
const PAGE_HOSTS = new Set(["freesound.org", "www.jamendo.com", "jamendo.com", "www.flickr.com", "flickr.com", "commons.wikimedia.org", "stocksnap.io"]);
// Openverse's own small copy of a photo: /v1/images/<id>/thumb/.
const THUMB_PATH = /^\/v1\/images\/[0-9a-f-]{36}\/thumb\/$/;

export type OpenverseKind = "image" | "music" | "sound";

const isAudioHost = (host: string) => host === FREESOUND_FILES || JAMENDO_FILES.test(host);
const isPhotoHost = (host: string) => PHOTO_FILES.has(host);
const isThumb = (host: string, path: string) => host === "api.openverse.org" && THUMB_PATH.test(path);
const onPages = (host: string) => PAGE_HOSTS.has(host);

// Whether an address is one Openverse's results may have us fetch: a file of theirs, or one of its photos' small copies.
export const isOpenverseFile = (address: string): boolean => httpsOn(address, (host, path) => isAudioHost(host) || isPhotoHost(host) || isThumb(host, path)) !== null;
export const isOpenverseId = (id: string): boolean => UUID.test(id);

// The address of a search's page. Photos are JPEGs of medium or large size; music is Openverse's music category;
// sound effects are Freesound's sounds (Openverse marks few of them as a category). Without words: what it has.
export function openverseSearchUrl(kind: OpenverseKind, query: string, page: number): string {
  const params = new URLSearchParams({ license: LICENSES, page_size: String(OPENVERSE_PAGE), page: String(page), mature: "false" });
  const words = query.trim();
  if (words) params.set("q", words);
  if (kind === "image") {
    params.set("source", PHOTO_SOURCES);
    params.set("extension", "jpg");
    params.set("size", "medium,large");
    return `${API}/images/?${params}`;
  }
  if (kind === "music") params.set("category", "music");
  else params.set("source", "freesound");
  return `${API}/audio/?${params}`;
}

export const openverseDetailUrl = (kind: "image" | "audio", id: string) => `${API}/${kind === "image" ? "images" : "audio"}/${encodeURIComponent(id)}/`;

const shortId = (id: string) => id.replace(/-/g, "").slice(0, 16);

// One sound or piece of music as an item, or null when it is not one we take: a licence we leave out, a file anywhere
// but the source's file servers, or anything Openverse marks as mature.
export function readOpenverseAudio(raw: unknown): StockItem | null {
  if (!isRecord(raw) || raw.mature === true) return null;
  const id = text(raw.id);
  if (!UUID.test(id)) return null;
  const file = httpsOn(raw.url, isAudioHost);
  if (!file) return null;
  const title = line(raw.title, 80) || "Untitled";
  const by = line(raw.creator, 60) || "Unknown";
  const page = httpsOn(raw.foreign_landing_url, onPages);
  const licensed = ccLicense(raw, title, by, page);
  if (!licensed) return null;
  const ms = typeof raw.duration === "number" && Number.isFinite(raw.duration) && raw.duration > 0 ? raw.duration : null;
  const words = slug(title);
  return {
    id: `openverse:audio:${id}`,
    source: "openverse",
    kind: "audio",
    title,
    seconds: ms === null ? null : Math.round(ms / 100) / 10,
    width: null,
    height: null,
    by,
    byUrl: httpsOn(raw.creator_url, onPages),
    ...licensed,
    page,
    thumb: null,
    preview: file,
    file,
    fileName: `${words ? `${words}-` : ""}openverse-${shortId(id)}.mp3`,
  };
}

// One photo as an item, or null on the same terms.
export function readOpenverseImage(raw: unknown): StockItem | null {
  if (!isRecord(raw) || raw.mature === true) return null;
  const id = text(raw.id);
  if (!UUID.test(id)) return null;
  const file = httpsOn(raw.url, isPhotoHost);
  if (!file || !/\.jpe?g$/i.test(new URL(file).pathname)) return null;
  const thumb = httpsOn(raw.thumbnail, isThumb) ?? file;
  const title = line(raw.title, 80) || "Untitled photo";
  const by = line(raw.creator, 60) || "Unknown";
  const page = httpsOn(raw.foreign_landing_url, onPages);
  const licensed = ccLicense(raw, title, by, page);
  if (!licensed) return null;
  const words = slug(title);
  return {
    id: `openverse:image:${id}`,
    source: "openverse",
    kind: "image",
    title,
    seconds: null,
    width: whole(raw.width) || null,
    height: whole(raw.height) || null,
    by,
    byUrl: httpsOn(raw.creator_url, onPages),
    ...licensed,
    page,
    thumb,
    preview: null,
    file,
    fileName: `${words ? `${words}-` : ""}openverse-${shortId(id)}.jpg`,
  };
}

export function readOpenverseSearch(kind: OpenverseKind, body: unknown, page: number): StockPage {
  if (!isRecord(body)) return { items: [], more: false };
  const read = kind === "image" ? readOpenverseImage : readOpenverseAudio;
  const items = (Array.isArray(body.results) ? body.results : []).map(read).filter((item): item is StockItem => item !== null);
  const pages = typeof body.page_count === "number" ? body.page_count : 0;
  return { items, more: page < Math.min(pages, OPENVERSE_PAGES) };
}

// A photo's small copy is Openverse's own, already small: it is used as it is.
export const openversePicture = (address: string): string | null => httpsOn(address, (host, path) => isThumb(host, path) || isPhotoHost(host));
