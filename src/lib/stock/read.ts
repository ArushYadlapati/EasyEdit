// Reading the stock sources' answers: small pure helpers shared by pexels.ts, pixabay.ts and openverse.ts. Anything
// that is not what a source sends is left out; every address kept is https on a host the source's reader allows.

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
export const text = (value: unknown): string => (typeof value === "string" ? value : "");
export const whole = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

// Words someone else wrote, for one line: control and format characters out, white space made single, cut to `max`.
export const line = (value: unknown, max: number) =>
  Array.from(text(value).replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim())
    .slice(0, max)
    .join("");

// A file name from words: lowercase letters and digits, joined by hyphens.
export const slug = (words: string) =>
  words
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

// An https address on an allowed host, with no name or password in it, or null.
export function httpsOn(value: unknown, allowed: (host: string, path: string) => boolean): string | null {
  try {
    const url = new URL(text(value));
    return url.protocol === "https:" && allowed(url.hostname, url.pathname) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export const hostIn = (hosts: ReadonlySet<string>) => (host: string) => hosts.has(host);

// A Creative Commons licence we take, as a person reads it, and the credit line it asks for; null for one we leave out.
// Only CC0, CC BY and the public domain are taken: share-alike (CC BY-SA) would make a video set to it share-alike
// too, and NonCommercial would stop a creator's video from earning money.
export function ccLicense(raw: Record<string, unknown>, title: string, by: string, page: string | null): { license: string; credit: string | null } | null {
  const code = text(raw.license);
  if (code === "cc0") return { license: "CC0", credit: null };
  if (code === "pdm") return { license: "Public domain", credit: null };
  if (code !== "by") return null;
  const version = /^\d(\.\d)?$/.test(text(raw.license_version)) ? text(raw.license_version) : "4.0";
  const license = `CC BY ${version}`;
  const where = page ? ` (${page})` : "";
  return { license, credit: `"${title}" by ${by}${where}, licensed under ${license}: https://creativecommons.org/licenses/by/${version}/` };
}

// A title made from a source's own words for it, or from its page's address.
export const titleFrom = (words: string, fallback: string) => line(words, 80) || fallback;
