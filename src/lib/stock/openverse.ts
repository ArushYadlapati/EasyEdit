import type { AgentStockItem, AgentStockPage } from "./types";

// Openverse's audio search, as far as an agent uses it: music (Jamendo's catalogue) and sound effects (Freesound's),
// under licences that allow use in a video that is sold or changed: CC0, CC BY and the public domain. Share-alike
// (CC BY-SA) is left out because a video set to such music would have to be shared under it too, and NonCommercial
// because a creator's video may earn money. Pure: nothing here fetches. Every address an item carries is checked to be
// https on the source's own file servers.

const API = "https://api.openverse.org/v1/audio/";
const LICENSES = "cc0,by,pdm";
export const OPENVERSE_PAGE = 20; // the most Openverse gives a request without a key
export const OPENVERSE_PAGES = 12; // and how far it pages: 240 results
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FREESOUND_FILES = "cdn.freesound.org";
const JAMENDO_FILES = /^(?:[a-z0-9-]+\.)?storage\.jamendo\.com$/;
const PAGE_HOSTS = new Set(["freesound.org", "www.jamendo.com", "jamendo.com"]);

export type AudioKind = "music" | "sound";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
// Words someone else wrote, for one line: control characters out, white space made single, cut to `max` characters.
const line = (value: unknown, max: number) => Array.from(text(value).replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim()).slice(0, max).join("");
const slug = (words: string) => words.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

function httpsOn(value: unknown, allowed: (host: string) => boolean): string | null {
  try {
    const url = new URL(text(value));
    return url.protocol === "https:" && allowed(url.hostname) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

const isFileHost = (host: string) => host === FREESOUND_FILES || JAMENDO_FILES.test(host);
export const isAudioFile = (address: string): boolean => httpsOn(address, isFileHost) !== null;
export const isOpenverseId = (id: string): boolean => UUID.test(id);

// The address of a search's page. Music is Openverse's music category; sound effects are Freesound's sounds (Openverse
// marks few of them as a category).
export function audioSearchUrl(kind: AudioKind, query: string, page: number): string {
  const params = new URLSearchParams({ license: LICENSES, page_size: String(OPENVERSE_PAGE), page: String(page), mature: "false" });
  const words = query.trim();
  if (words) params.set("q", words);
  if (kind === "music") params.set("category", "music");
  else params.set("source", "freesound");
  return `${API}?${params}`;
}

export const audioDetailUrl = (id: string) => `${API}${encodeURIComponent(id)}/`;

// The licence as a person reads it, and the credit line it asks for. null for a licence we do not take.
function licenseOf(raw: Record<string, unknown>, title: string, by: string, page: string | null): { license: string; credit: string | null } | null {
  const code = text(raw.license);
  if (code === "cc0") return { license: "CC0", credit: null };
  if (code === "pdm") return { license: "Public domain", credit: null };
  if (code !== "by") return null;
  const version = /^\d(\.\d)?$/.test(text(raw.license_version)) ? text(raw.license_version) : "4.0";
  const license = `CC BY ${version}`;
  const where = page ? ` (${page})` : "";
  return { license, credit: `"${title}" by ${by}${where}, licensed under ${license}: https://creativecommons.org/licenses/by/${version}/` };
}

// One result of Openverse's as an item, or null when it is not one we take: a licence we leave out, a file anywhere
// but the source's file servers, or anything Openverse marks as mature.
export function readAudio(raw: unknown): AgentStockItem | null {
  if (!isRecord(raw) || raw.mature === true) return null;
  const id = text(raw.id);
  if (!UUID.test(id)) return null;
  const file = httpsOn(raw.url, isFileHost);
  if (!file) return null;
  const title = line(raw.title, 80) || "Untitled";
  const by = line(raw.creator, 60) || "Unknown";
  const page = httpsOn(raw.foreign_landing_url, (host) => PAGE_HOSTS.has(host));
  const licensed = licenseOf(raw, title, by, page);
  if (!licensed) return null;
  const ms = typeof raw.duration === "number" && Number.isFinite(raw.duration) && raw.duration > 0 ? raw.duration : null;
  const words = slug(title);
  return {
    id: `audio:${id}`,
    kind: "audio",
    title,
    seconds: ms === null ? null : Math.round(ms / 100) / 10,
    width: null,
    height: null,
    by,
    ...licensed,
    page,
    thumb: null,
    file,
    fileName: `${words ? `${words}-` : ""}openverse-${id.replace(/-/g, "").slice(0, 16)}.mp3`,
  };
}

export function readAudioSearch(body: unknown, page: number): AgentStockPage {
  if (!isRecord(body)) return { items: [], more: false };
  const items = (Array.isArray(body.results) ? body.results : []).map(readAudio).filter((item): item is AgentStockItem => item !== null);
  const pages = typeof body.page_count === "number" ? body.page_count : 0;
  return { items, more: page < Math.min(pages, OPENVERSE_PAGES) };
}
