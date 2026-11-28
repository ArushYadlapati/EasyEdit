import "server-only";
import { audioDetailUrl, audioSearchUrl, isAudioFile, isOpenverseId, OPENVERSE_PAGES, readAudio, readAudioSearch } from "./openverse";
import { agentItemOf, detailUrl, isStockFile, readOne, readSearch, searchUrl, sizedPicture } from "./pexels";
import { escapeQuoted } from "@/lib/timeline/describe";
import { STOCK_MESSAGES, STOCK_PAGES, type AgentStockItem, type AgentStockKind, type AgentStockPage } from "./types";

// Stock for an AI agent, on the server: searches and look-ups at Pexels (with this server's key) and Openverse (no
// key), and the files themselves. Only the words, the page and an id go out: nothing about who asks.

export type AgentStockDeps = { pexelsKey: string | null; fetch?: typeof fetch };
export type Found<T> = { ok: true; value: T } | { ok: false; message: string };

const TIMEOUT_MS = 10_000;
// Openverse asks that a client say who it is.
const OPENVERSE_AGENT = "EasyEdit (https://easyedit.arush.dev)";

export const AGENT_STOCK_MESSAGES = {
  noPexels: "Stock videos and photos aren't set up on this server yet. Music and sound effects work.",
  failed: STOCK_MESSAGES.failed,
  busy: STOCK_MESSAGES.busy,
  badId: (id: string) => `"${escapeQuoted(id)}" is not a stock id. Use one from search_stock, such as "video:6754822" or "audio:…".`,
  gone: (id: string) => `Stock item ${id} is no longer there. Search again.`,
} as const;

const fail = <T>(message: string): Found<T> => ({ ok: false, message });

async function askFor(deps: AgentStockDeps, address: string, init: RequestInit): Promise<Found<unknown> & { status?: number }> {
  let answer: Response;
  try {
    answer = await (deps.fetch ?? fetch)(address, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return fail(AGENT_STOCK_MESSAGES.failed);
  }
  if (answer.status === 429) return fail(AGENT_STOCK_MESSAGES.busy);
  if (answer.status === 404) return { ok: false, message: "", status: 404 };
  if (!answer.ok) return fail(AGENT_STOCK_MESSAGES.failed);
  return { ok: true, value: await answer.json().catch(() => null) };
}

const pexelsInit = (key: string): RequestInit => ({ headers: { authorization: key } });
const openverseInit: RequestInit = { headers: { "user-agent": OPENVERSE_AGENT, accept: "application/json" } };

export const lastPage = (kind: AgentStockKind) => (kind === "music" || kind === "sound" ? OPENVERSE_PAGES : STOCK_PAGES);

export async function searchAgentStock(deps: AgentStockDeps, kind: AgentStockKind, query: string, page: number): Promise<Found<AgentStockPage>> {
  if (kind === "music" || kind === "sound") {
    const found = await askFor(deps, audioSearchUrl(kind, query, page), openverseInit);
    if (!found.ok) return fail(found.message || AGENT_STOCK_MESSAGES.failed);
    return { ok: true, value: readAudioSearch(found.value, page) };
  }
  if (!deps.pexelsKey) return fail(AGENT_STOCK_MESSAGES.noPexels);
  const found = await askFor(deps, searchUrl(kind, query, page), pexelsInit(deps.pexelsKey));
  if (!found.ok) return fail(found.message || AGENT_STOCK_MESSAGES.failed);
  const { items, more } = readSearch(kind, found.value);
  return { ok: true, value: { items: items.map(agentItemOf), more: more && page < STOCK_PAGES } };
}

// "video:<n>", "image:<n>" or "audio:<uuid>", read again at its source: an agent's id is never trusted for a file's address.
export async function agentStockById(deps: AgentStockDeps, stockId: string): Promise<Found<AgentStockItem>> {
  const colon = stockId.indexOf(":");
  const kind = colon < 0 ? stockId : stockId.slice(0, colon);
  const id = colon < 0 ? "" : stockId.slice(colon + 1);
  if (kind === "audio" && isOpenverseId(id)) {
    const found = await askFor(deps, audioDetailUrl(id), openverseInit);
    if (!found.ok) return fail(found.status === 404 ? AGENT_STOCK_MESSAGES.gone(stockId) : found.message);
    const item = readAudio(found.value);
    return item ? { ok: true, value: item } : fail(AGENT_STOCK_MESSAGES.gone(stockId));
  }
  if ((kind === "video" || kind === "image") && /^[1-9]\d{0,14}$/.test(id)) {
    if (!deps.pexelsKey) return fail(AGENT_STOCK_MESSAGES.noPexels);
    const found = await askFor(deps, detailUrl(kind, id), pexelsInit(deps.pexelsKey));
    if (!found.ok) return fail(found.status === 404 ? AGENT_STOCK_MESSAGES.gone(stockId) : found.message);
    const item = readOne(kind, found.value);
    return item ? { ok: true, value: agentItemOf(item) } : fail(AGENT_STOCK_MESSAGES.gone(stockId));
  }
  return fail(AGENT_STOCK_MESSAGES.badId(stockId));
}

// A file from a stock source's file servers, whole, or null when it can't be had or is larger than maxBytes. The
// source is told nothing about who asks (no cookies, no referrer).
export async function stockBytes(deps: { fetch?: typeof fetch }, address: string, maxBytes: number, timeoutMs: number): Promise<Uint8Array<ArrayBuffer> | "too-large" | null> {
  if (!isStockFile(address) && !isAudioFile(address)) return null;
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
export async function stockPictures(deps: { fetch?: typeof fetch }, items: AgentStockItem[], max: number): Promise<{ of: number; data: string }[]> {
  const wanted = items.slice(0, max).flatMap((item, i) => {
    const address = item.thumb ? sizedPicture(item.thumb, 320) : null;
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
