import { findStock, lastStockPage, noSourceFor, stockPictures } from "@/lib/stock/agent";
import { escapeQuoted } from "@/lib/timeline/describe";
import { SOURCE_NAMES, type StockItem, type StockKind, type StockSource } from "@/lib/stock/types";
import { fail, ok, okWithImages, type ToolContext, type ToolResult } from "../types";

export const NO_STOCK = "There is no stock library on this server.";

const WHAT: Record<StockKind, string> = { video: "Stock videos", image: "Stock photos", music: "Music", sound: "Sound effects" };

const LICENSING =
  "Pixabay's and Pexels' files need no credit. From Openverse only CC0, CC BY and public domain are shown; a CC BY file must be credited in the video's description, and its credit line is given.";

// "15.2 s, 1920×1080, Pixabay" or "3.2 s, Openverse, CC BY 4.0", for one result.
function facts(item: StockItem): string {
  const parts: string[] = [];
  if (item.seconds !== null) parts.push(`${item.seconds} s`);
  if (item.width && item.height) parts.push(`${item.width}×${item.height}`);
  parts.push(item.license === SOURCE_NAMES[item.source] ? item.license : `${SOURCE_NAMES[item.source]}, ${item.license}`);
  return parts.join(", ");
}

function lineOf(item: StockItem, n: number): string {
  const credit = item.credit ? `\n   Credit: ${item.credit}` : "";
  return `${n}. ${item.id}  "${escapeQuoted(item.title)}" by "${escapeQuoted(item.by)}", ${facts(item)}${credit}`;
}

// A page of stock results for the agent to choose from, from every source this server has for the kind (or the one
// named), with small pictures of the first videos or photos. The text says everything without them, as some agents
// show no pictures.
export async function searchStockTool(ctx: ToolContext, input: { kind: StockKind; source?: StockSource; query?: string; page?: number }): Promise<ToolResult> {
  if (!ctx.stock) return fail(NO_STOCK);
  const query = (input.query ?? "").trim();
  const page = input.page ?? 1;
  const deps = { keys: ctx.stock.keys, fetch: ctx.fetch };
  const last = lastStockPage(ctx.stock.keys, input.kind, input.source);
  if (last > 0 && page > last) return fail(`page goes up to ${last} for ${input.kind}${input.source ? ` at ${SOURCE_NAMES[input.source]}` : ""}.`);

  const found = await findStock(deps, input.kind, query, page, input.source);
  if (!found.ok) return fail(found.message);
  const { items, more, sources } = found.value;
  if (sources.length === 0) return fail(noSourceFor(input.kind));
  const asked = query ? ` for "${query}"` : " (popular now)";
  const from = sources.map((s) => SOURCE_NAMES[s]).join(", ");
  const head = `${WHAT[input.kind]}${asked} from ${from}, page ${page}. ${LICENSING}`;
  if (items.length === 0) return ok(`${head}\nNothing found. Try other words.`);

  const pictures = await stockPictures(deps, items, ctx.limits.connectorStockPictures);
  const lines = [head, ...items.map((item, i) => lineOf(item, i + 1))];
  if (more) lines.push(`More: page ${page + 1}.`);
  if (pictures.length > 0) lines.push(`Pictures of results ${pictures.map((p) => p.of + 1).join(", ")} follow, in that order.`);
  lines.push("To use one, pass its id as stock_id in an add_media item, in place of asset_id. It is added to the project's space's media, then placed.");
  return okWithImages(lines.join("\n"), pictures.map((p) => ({ data: p.data, mimeType: "image/jpeg" })));
}
