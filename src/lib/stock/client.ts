import type { AssetView } from "@/lib/media/types";
import { STOCK_MESSAGES, type StockItem, type StockKind, type StockResult, type StockSource } from "./types";

// The browser's side of the stock library: asks this server for a page of a search, and asks it to add a chosen result
// to the space's library (the server fetches the file from its source and stores it, as some sources' file servers
// don't let a web page read their files).

export type StockSearch = { ok: true; result: StockResult } | { ok: false; message: string };
export type StockAdded = { ok: true; asset: AssetView } | { ok: false; message: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const messageOf = (body: unknown, fallback: string) => (isRecord(body) && typeof body.message === "string" && body.message ? body.message : fallback);

export async function searchStock(kind: StockKind, query: string, page: number, source: StockSource | null, signal?: AbortSignal, fetchFn: typeof fetch = fetch): Promise<StockSearch> {
  try {
    const params = new URLSearchParams({ kind, q: query.trim(), page: String(page) });
    if (source) params.set("source", source);
    const response = await fetchFn(`/api/stock?${params}`, { signal });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, message: messageOf(body, STOCK_MESSAGES.failed) };
    if (!isRecord(body)) return { ok: false, message: STOCK_MESSAGES.failed };
    return {
      ok: true,
      result: {
        sources: Array.isArray(body.sources) ? (body.sources as StockSource[]) : [],
        items: Array.isArray(body.items) ? (body.items as StockItem[]) : [],
        more: body.more === true,
      },
    };
  } catch {
    return { ok: false, message: STOCK_MESSAGES.failed };
  }
}

// Puts a result into the space's library. Answers the library's new entry (or the one it had already).
export async function addStock(spaceId: string, item: Pick<StockItem, "id">, fetchFn: typeof fetch = fetch): Promise<StockAdded> {
  try {
    const response = await fetchFn(`/api/stock/add?${new URLSearchParams({ space: spaceId })}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: item.id }),
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok || !isRecord(body) || !isRecord(body.asset)) return { ok: false, message: messageOf(body, STOCK_MESSAGES.fileFailed) };
    return { ok: true, asset: body.asset as AssetView };
  } catch {
    return { ok: false, message: STOCK_MESSAGES.fileFailed };
  }
}
