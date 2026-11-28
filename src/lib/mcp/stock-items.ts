import { agentStockById } from "@/lib/stock/agent";
import { IMPORT_MESSAGES, importFailure, importStock, stockAddedToday, type Imported, type StockStorage } from "@/lib/stock/import";
import type { AgentStockItem } from "@/lib/stock/types";
import { NO_STOCK } from "./tools/search-stock";
import { escapeQuoted } from "@/lib/timeline/describe";
import type { SpaceToolContext } from "./types";

// The stock part of add_media: each item that names a stock_id is looked up again at its source and put into the
// project's space's media (or found there, when the space already has it), so the rest of add_media sees only assets.

export type StockNamed = { asset_id?: string; stock_id?: string };
export type WithAssets<T> = { ok: true; items: (T & { asset_id: string })[]; notes: string[] } | { ok: false; text: string };

export const NO_STORAGE =
  "This space has no storage connected, so stock can't be added to it from here. Connect Google Drive in the space's settings, or add stock from the editor's Media tab.";
export const oneOf = (i: number) => `items[${i}]: give asset_id or stock_id, one of the two.`;
// A call has 60 s. An import is not started once this much has gone: the next one could run past the end.
const START_BY_MS = 20_000;
export const outOfTime = (added: number) =>
  `Stopped after ${added === 1 ? "1 stock file" : `${added} stock files`}, to answer in time. ${added === 1 ? "It is" : "They are"} in the space's media now. Send the same call again: what is in already is used, not fetched again.\nNothing was applied to the timeline.`;
export const tooManyStock = (limit: number) => `At most ${limit} stock items per add_media call: each is fetched and stored first. Send the rest in another call.`;

function noteOf(i: number, item: AgentStockItem, { asset, reused }: Imported): string {
  const where = reused ? "was already in this space's media" : "is now in this space's media";
  const credit = item.credit ? ` Put this credit in the video's description: ${item.credit}` : "";
  return `items[${i}]: stock ${item.id} ("${escapeQuoted(item.title)}", ${item.license}) ${where} as asset ${asset.id}.${credit}`;
}

export async function withStockAssets<T extends StockNamed>(ctx: SpaceToolContext, items: T[]): Promise<WithAssets<T>> {
  for (const [i, item] of items.entries()) if ((item.asset_id === undefined) === (item.stock_id === undefined)) return { ok: false, text: oneOf(i) };
  const stock = items.flatMap((item, i) => (item.stock_id === undefined ? [] : [{ i, id: item.stock_id }]));
  if (stock.length === 0) return { ok: true, items: items as (T & { asset_id: string })[], notes: [] };
  if (!ctx.stock) return { ok: false, text: NO_STOCK };
  if (stock.length > ctx.limits.connectorStockItems) return { ok: false, text: tooManyStock(ctx.limits.connectorStockItems) };

  const deps = { pexelsKey: ctx.stock.pexelsKey, fetch: ctx.fetch };
  const found = await Promise.all(stock.map(({ id }) => agentStockById(deps, id)));
  for (const [k, result] of found.entries()) if (!result.ok) return { ok: false, text: `items[${stock[k].i}]: ${result.message}\nNothing was applied.` };
  const picked = found.map((result) => (result as { ok: true; value: AgentStockItem }).value);

  if ((await stockAddedToday(ctx.db, ctx.user.id)) >= ctx.limits.connectorStockPerDay) return { ok: false, text: IMPORT_MESSAGES.dayUsedUp(ctx.limits.connectorStockPerDay) };
  let drive: StockStorage | null;
  try {
    drive = await ctx.stock.storage(ctx.db, ctx.actor.spaceId);
  } catch (error) {
    return { ok: false, text: importFailure(error) };
  }
  if (!drive) return { ok: false, text: NO_STORAGE };

  // One at a time: each holds a whole file in memory while it is sent on.
  const importDeps = { db: ctx.db, drive, origin: ctx.stock.origin, fetch: ctx.fetch };
  const done: Imported[] = [];
  const started = Date.now();
  for (const [k, item] of picked.entries()) {
    if (k > 0 && Date.now() - started > START_BY_MS) return { ok: false, text: outOfTime(done.length) };
    try {
      done.push(await importStock(importDeps, ctx.actor, item));
    } catch (error) {
      const kept = done.filter((d) => !d.reused).length;
      const keptNote = kept > 0 ? ` The ${kept === 1 ? "stock file" : `${kept} stock files`} before it ${kept === 1 ? "is" : "are"} in the space's media now, and a repeat uses ${kept === 1 ? "it" : "them"}.` : "";
      return { ok: false, text: `items[${stock[k].i}]: ${importFailure(error)}\nNothing was applied to the timeline.${keptNote}` };
    }
  }

  const assetOf = new Map(stock.map(({ i }, k) => [i, done[k].asset.id]));
  return {
    ok: true,
    items: items.map((item, i) => ({ ...item, asset_id: item.asset_id ?? assetOf.get(i)! })),
    notes: stock.map(({ i }, k) => noteOf(i, picked[k], done[k])),
  };
}
