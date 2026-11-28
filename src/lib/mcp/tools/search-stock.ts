import { lastPage, searchAgentStock, stockPictures } from "@/lib/stock/agent";
import { escapeQuoted } from "@/lib/timeline/describe";
import type { AgentStockItem, AgentStockKind } from "@/lib/stock/types";
import { fail, ok, okWithImages, type ToolContext, type ToolResult } from "../types";

export const NO_STOCK = "There is no stock library on this server.";

const WHAT: Record<AgentStockKind, string> = {
  video: "Stock videos from Pexels",
  image: "Stock photos from Pexels",
  music: "Music from Openverse (Jamendo's catalogue)",
  sound: "Sound effects from Openverse (Freesound's)",
};

const LICENSING: Record<AgentStockKind, string> = {
  video: "Pexels' files are free to use, with no credit needed.",
  image: "Pexels' files are free to use, with no credit needed.",
  music: "Only CC0, CC BY and public domain are shown. A CC BY file must be credited in the video's description; its credit line is given.",
  sound: "Only CC0, CC BY and public domain are shown. A CC BY file must be credited in the video's description; its credit line is given.",
};

// "1920×1080", "15.2 s", or nothing, for one result.
function facts(item: AgentStockItem): string {
  const parts: string[] = [];
  if (item.seconds !== null) parts.push(`${item.seconds} s`);
  if (item.width && item.height) parts.push(`${item.width}×${item.height}`);
  if (item.kind === "audio") parts.push(item.license);
  return parts.join(", ");
}

function lineOf(item: AgentStockItem, n: number): string {
  const about = facts(item);
  const credit = item.credit ? `\n   Credit: ${item.credit}` : "";
  return `${n}. ${item.id}  "${escapeQuoted(item.title)}" by "${escapeQuoted(item.by)}"${about ? `, ${about}` : ""}${credit}`;
}

// A page of stock results for the agent to choose from, with small pictures of the first videos or photos. The text
// says everything without them, as some agents show no pictures.
export async function searchStockTool(ctx: ToolContext, input: { kind: AgentStockKind; query?: string; page?: number }): Promise<ToolResult> {
  if (!ctx.stock) return fail(NO_STOCK);
  const query = (input.query ?? "").trim();
  const page = input.page ?? 1;
  const last = lastPage(input.kind);
  if (page > last) return fail(`page goes up to ${last} for ${input.kind}.`);

  const deps = { pexelsKey: ctx.stock.pexelsKey, fetch: ctx.fetch };
  const found = await searchAgentStock(deps, input.kind, query, page);
  if (!found.ok) return fail(found.message);
  const { items, more } = found.value;
  const asked = query ? ` for "${query}"` : input.kind === "video" || input.kind === "image" ? " (popular now)" : "";
  const head = `${WHAT[input.kind]}${asked}, page ${page}. ${LICENSING[input.kind]}`;
  if (items.length === 0) return ok(`${head}\nNothing found. Try other words.`);

  const pictures = await stockPictures(deps, items, ctx.limits.connectorStockPictures);
  const lines = [head, ...items.map((item, i) => lineOf(item, i + 1))];
  if (more) lines.push(`More: page ${page + 1}.`);
  if (pictures.length > 0) lines.push(`Pictures of results ${pictures.map((p) => p.of + 1).join(", ")} follow, in that order.`);
  lines.push("To use one, pass its id as stock_id in an add_media item, in place of asset_id. It is added to the project's space's media, then placed.");
  return okWithImages(lines.join("\n"), pictures.map((p) => ({ data: p.data, mimeType: "image/jpeg" })));
}
