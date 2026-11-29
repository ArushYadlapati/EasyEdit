import "server-only";
import type { StockKeys } from "./config";
import { interleave, isStockFile, lastPageOf, parseStockId, pictureOf, PROVIDERS, sourcesFor, type Ask } from "./sources";
import { escapeQuoted } from "@/lib/timeline/describe";
import { NO_SOURCE, SOURCE_NAMES, STOCK_MESSAGES, type StockItem, type StockKind, type StockPage, type StockResult, type StockSource } from "./types";

// Stock on the server, for the editor and for an AI agent alike: a search of every source this server can use (or the
// one picked), a result looked up again by its id, and the files themselves. Only the words, the page and an id go to
// a source: nothing about who asks.

export type StockDeps = { keys: StockKeys; fetch?: typeof fetch };
export type Found<T> = { ok: true; value: T } | { ok: false; message: string };

const TIMEOUT_MS = 10_000;
const PLURAL: Record<StockKind, string> = { video: "videos", image: "photos", music: "music", sound: "sound effects" };

export const STOCK_LOOKUP_MESSAGES = {
  badId: (id: string) => `"${escapeQuoted(id)}" is not a stock id. Use one from search_stock, such as "pixabay:video:125" or "openverse:audio:…".`,
  gone: (id: string) => `Stock item ${id} is no longer there. Search again.`,
  off: (source: StockSource) => `${SOURCE_NAMES[source]} isn't set up on this server, so its stock can't be added. Search again.`,
  notThere: (source: StockSource, kind: StockKind) => `${SOURCE_NAMES[source]} has no ${PLURAL[kind]} on this server.`,
} as const;

const fail = <T>(message: string): Found<T> => ({ ok: false, message });

async function askFor(deps: StockDeps, ask: Ask): Promise<Found<unknown> & { status?: number }> {
  let answer: Response;
  try {
    answer = await (deps.fetch ?? fetch)(ask.url, { ...ask.init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return { ok: false, message: STOCK_MESSAGES.failed };
  }
  if (answer.status === 429) return { ok: false, message: STOCK_MESSAGES.busy, status: 429 };
  if (answer.status === 404) return { ok: false, message: "", status: 404 };
  if (!answer.ok) return { ok: false, message: STOCK_MESSAGES.failed, status: answer.status };
  return { ok: true, value: await answer.json().catch(() => null) };
}

// The furthest page a search of this kind (at this source, if one is picked) reaches on this server.
export const lastStockPage = (keys: StockKeys, kind: StockKind, source?: StockSource): number => lastPageOf(source ? [source] : sourcesFor(keys, kind));

// A page of a search: every source this server has for the kind, or only the one picked, asked at once, their results
// taken in turn. A source that fails is left out of the page; only when every one fails is the search a failure (busy
// when one of them said so). No source for the kind: an empty page, with no sources, so the library can say why.
export async function findStock(deps: StockDeps, kind: StockKind, query: string, page: number, source?: StockSource): Promise<Found<StockResult>> {
  const available = sourcesFor(deps.keys, kind);
  if (source && !available.includes(source)) return fail(STOCK_LOOKUP_MESSAGES.notThere(source, kind));
  const sources = source ? [source] : available;
  const asked = sources.filter((s) => page <= PROVIDERS[s].pages);
  if (asked.length === 0) return { ok: true, value: { sources, items: [], more: false } };

  const answers = await Promise.all(
    asked.map(async (s): Promise<Found<StockPage>> => {
      const provider = PROVIDERS[s];
      const found = await askFor(deps, provider.search(kind, query, page, deps.keys));
      return found.ok ? { ok: true, value: provider.read(kind, found.value, page) } : fail(found.message || STOCK_MESSAGES.failed);
    }),
  );
  const pages = answers.flatMap((answer) => (answer.ok ? [answer.value] : []));
  if (pages.length === 0) {
    const busy = answers.some((answer) => !answer.ok && answer.message === STOCK_MESSAGES.busy);
    return fail(busy ? STOCK_MESSAGES.busy : STOCK_MESSAGES.failed);
  }
  return { ok: true, value: { sources, items: interleave(pages.map((p) => p.items)), more: pages.some((p) => p.more) } };
}

// Why a kind has no source here, for a tab or an agent's search that finds none to ask.
export const noSourceFor = (kind: StockKind) => NO_SOURCE[kind];

// A result named by its id, read again at its source: an id is never trusted for a file's address.
export async function stockById(deps: StockDeps, stockId: string): Promise<Found<StockItem>> {
  const id = parseStockId(stockId);
  if (!id) return fail(STOCK_LOOKUP_MESSAGES.badId(stockId));
  const provider = PROVIDERS[id.source];
  if (!provider.on(deps.keys)) return fail(STOCK_LOOKUP_MESSAGES.off(id.source));
  const ask = provider.detail(id, deps.keys);
  if (!ask) return fail(STOCK_LOOKUP_MESSAGES.badId(stockId));
  const found = await askFor(deps, ask);
  if (!found.ok) return fail(found.status === 404 ? STOCK_LOOKUP_MESSAGES.gone(stockId) : found.message || STOCK_MESSAGES.failed);
  const item = provider.readOne(id, found.value);
  return item ? { ok: true, value: item } : fail(STOCK_LOOKUP_MESSAGES.gone(stockId));
}

// A file from a stock source's own servers, whole, or null when it can't be had or "too-large" when it is larger than
// maxBytes. The source is told nothing about who asks (no cookies, no referrer).
export async function stockBytes(deps: { fetch?: typeof fetch }, address: string, maxBytes: number, timeoutMs: number): Promise<Uint8Array<ArrayBuffer> | "too-large" | null> {
  if (!isStockFile(address)) return null;
  try {
    // No redirect is followed: the file servers send files themselves, so one would lead somewhere unchecked.
    const answer = await (deps.fetch ?? fetch)(address, { credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    if (!answer.ok || !answer.body) return null;
    const said = Number(answer.headers.get("content-length"));
    if (Number.isFinite(said) && said > maxBytes) {
      await answer.body.cancel();
      return "too-large";
    }
    const parts: Uint8Array[] = [];
    let total = 0;
    for await (const part of answer.body as unknown as AsyncIterable<Uint8Array>) {
      total += part.byteLength;
      if (total > maxBytes) return "too-large";
      parts.push(part);
    }
    if (total === 0) return null;
    const whole = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      whole.set(part, at);
      at += part.byteLength;
    }
    return whole;
  } catch {
    return null;
  }
}

// Small pictures of the first results that have one, as base64 JPEGs, in the results' order: what an agent looks at
// to choose. A picture that can't be had is left out, so `of` says which result each one is.
export async function stockPictures(deps: { fetch?: typeof fetch }, items: StockItem[], max: number): Promise<{ of: number; data: string }[]> {
  const wanted = items.slice(0, max).flatMap((item, i) => {
    const address = pictureOf(item, 320);
    return address ? [{ of: i, address }] : [];
  });
  const got = await Promise.all(
    wanted.map(async ({ of, address }) => {
      const bytes = await stockBytes(deps, address, 200_000, 5_000);
      return bytes instanceof Uint8Array ? { of, data: Buffer.from(bytes).toString("base64") } : null;
    }),
  );
  return got.filter((picture): picture is { of: number; data: string } => picture !== null);
}
