import "server-only";
import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { assets } from "@/db/schema";
import type { Actor } from "@/lib/actor";
import type { DriveClient } from "@/lib/drive/client";
import { DriveError } from "@/lib/drive/token";
import { LIMITS } from "@/lib/limits";
import { probeBytes } from "@/workers/probe-media";
import { agentActorIdsOf } from "@/lib/projects/display-actor";
import { completeAssetFile, completeUpload, failPreview, listAssets, openAssetFile, openUpload, updateAsset } from "@/lib/media/service";
import type { AssetProbe, AssetView } from "@/lib/media/types";
import { MEDIA_MESSAGES } from "@/lib/media/messages";
import { ServiceError } from "@/lib/service-error";
import { graphemes } from "@/lib/text";
import { ConnectionBrokenError } from "@/lib/storage/google-oauth";
import { stockBytes } from "./agent";
import { jpegSize } from "./jpeg";
import { pictureOf } from "./sources";
import type { StockItem } from "./types";

// A stock file someone chose (in the editor's stock library, or through their AI agent), put into a space's library
// as an upload: the server fetches it from the source's file servers and sends it to the space's Drive. The server
// does it, not the browser, because some sources' file servers don't let a web page read their files. A file the
// space already has is not fetched again.

// The space's storage a stock file is sent to: its Drive client, named here so the connector needs no Drive code.
export type StockStorage = DriveClient;
// checkNew: the editor's daily upload allowance, run before a new file is stored (an agent's has its own, below).
export type StockImportDeps = { db: DB; drive: StockStorage; origin: string; fetch?: typeof fetch; checkNew?: () => Promise<void> };
export type Imported = { asset: AssetView; reused: boolean };

const FILE_TIMEOUT_MS = 25_000;
const MIME = { video: "video/mp4", image: "image/jpeg", audio: "audio/mpeg" } as const;
// A stock file's name ends with where it came from and its id there (pexels.ts, pixabay.ts, openverse.ts).
const STOCK_NAME = "-?(pexels-[0-9]+|pixabay-[0-9]+|openverse-[0-9a-f]+)[.](mp4|jpg|mp3)$";

export const IMPORT_MESSAGES = {
  tooLarge: (mb: number) => `That file is larger than ${mb} MB, too large to add. Pick a shorter clip, or another file.`,
  fileFailed: "Couldn't get that file from the stock library. Try again, or pick another.",
  unreadable: "That stock file couldn't be read. Pick another.",
  uploadFailed: "Couldn't put the file in this space's storage. Try again.",
  dayUsedUp: (limit: number) => `Your AI agents have added ${limit} stock files today, which is the limit. It frees up over the next 24 hours. The editor's stock library still works.`,
} as const;

// Stock files this member's AI agents added in the last day, in any space. Every agent of the member shares the one
// allowance, so connecting more agents does not raise it (as with the connector's other allowances, mcp/budget.ts).
export async function stockAddedToday(db: DB, userId: string): Promise<number> {
  return db.$count(assets, and(inArray(assets.uploadedBy, agentActorIdsOf(userId)), gt(assets.createdAt, sql`now() - interval '1 day'`), sql`${assets.fileName} ~ ${STOCK_NAME}`));
}

// The space's copy of this stock file, if it has one in its library.
async function alreadyHere(db: DB, actor: Actor, fileName: string): Promise<AssetView | null> {
  const [row] = await db
    .select({ id: assets.id })
    .from(assets)
    .where(and(eq(assets.spaceId, actor.spaceId), eq(assets.fileName, fileName), eq(assets.status, "ready"), isNull(assets.removedAt)))
    .limit(1);
  if (!row) return null;
  const [view] = await listAssets(db, actor, { ids: [row.id] });
  return view ?? null;
}

async function probeOf(item: StockItem, bytes: Uint8Array<ArrayBuffer>): Promise<AssetProbe | null> {
  if (item.kind === "image") {
    const size = jpegSize(bytes);
    return size ? { kind: "image", durationMs: null, ...size, fps: null, hasAudio: false, videoCodec: null } : null;
  }
  const probe = await probeBytes(bytes).catch(() => null);
  return probe?.kind === item.kind ? probe : null;
}

// Sends bytes `from` to the end to a Drive upload session in one piece. True when Drive holds the whole file.
async function send(fetchFn: typeof fetch, uploadUrl: string, bytes: Uint8Array<ArrayBuffer>, from: number): Promise<boolean> {
  if (from >= bytes.length) return true;
  try {
    const range = `bytes ${from}-${bytes.length - 1}/${bytes.length}`;
    const answer = await fetchFn(uploadUrl, { method: "PUT", headers: { "Content-Range": range }, body: bytes.subarray(from), signal: AbortSignal.timeout(FILE_TIMEOUT_MS) });
    await answer.body?.cancel();
    return answer.status === 200 || answer.status === 201;
  } catch {
    return false;
  }
}

// The still picture the library and the timeline show: the source's own small picture, best effort. A video or photo
// without one is shown as one uploaded from a browser that made none.
async function addPoster(deps: StockImportDeps, actor: Actor, assetId: string, item: StockItem): Promise<void> {
  const address = pictureOf(item, 640);
  if (!address) return;
  try {
    const bytes = await stockBytes(deps, address, LIMITS.mediaPosterBytes, 10_000);
    if (!(bytes instanceof Uint8Array)) return;
    const { uploadUrl } = await openAssetFile(deps, actor, assetId, { role: "poster", sizeBytes: bytes.length });
    if (await send(deps.fetch ?? fetch, uploadUrl, bytes, 0)) await completeAssetFile(deps, actor, assetId, "poster");
  } catch {
    // The file is in; a missing still picture is not worth failing it for.
  }
}

// The name the library shows: the title, who made it and the licence, so a credit the licence asks for is in sight.
// The title is cut, never the licence, to fit the library's name length.
function nameOf(item: StockItem): string {
  const tail = ` · ${graphemes(item.by).slice(0, 40).join("")} · ${item.license}`;
  const room = Math.max(1, LIMITS.mediaNameChars - graphemes(tail).length);
  const title = graphemes(item.title);
  return `${title.length > room ? `${title.slice(0, room - 1).join("").trimEnd()}…` : item.title}${tail}`;
}

export async function importStock(deps: StockImportDeps, actor: Actor, item: StockItem): Promise<Imported> {
  const before = await alreadyHere(deps.db, actor, item.fileName);
  if (before) return { asset: before, reused: true };

  const max = LIMITS.connectorStockFileBytes;
  const bytes = await stockBytes(deps, item.file, max, FILE_TIMEOUT_MS);
  if (bytes === "too-large") throw new ServiceError("INVALID", 400, IMPORT_MESSAGES.tooLarge(Math.round(max / 1024 / 1024)));
  if (!bytes) throw new ServiceError("PLATFORM_REFUSED", 502, IMPORT_MESSAGES.fileFailed);
  const probe = await probeOf(item, bytes);
  if (!probe) throw new ServiceError("INVALID", 400, IMPORT_MESSAGES.unreadable);

  const opened = await openUpload(deps, actor, { fileName: item.fileName, sizeBytes: bytes.length, mimeType: MIME[item.kind], lastModifiedMs: 0, probe });
  if (!(await send(deps.fetch ?? fetch, opened.uploadUrl, bytes, opened.offset))) throw new ServiceError("PLATFORM_REFUSED", 502, IMPORT_MESSAGES.uploadFailed);
  const done = await completeUpload(deps, actor, opened.asset.id);
  // No browser is here to make a video's preview copy. The sources' files are H.264 at 1080p at most, small enough to play as they are.
  if (done.kind === "video") await failPreview(deps.db, actor, done.id);
  if (done.kind !== "audio") await addPoster(deps, actor, done.id, item);
  // The file is in by now: a name that can't be stored leaves it under its file name rather than failing the call.
  const named = await updateAsset(deps.db, actor, done.id, { name: nameOf(item) }).catch(() => done);
  return { asset: named, reused: false };
}

// The words for a failed import, or for storage that could not be reached; anything that is not a refusal or Drive's
// answer is thrown again.
export function importFailure(error: unknown): string {
  if (error instanceof ServiceError) return error.message;
  if (error instanceof ConnectionBrokenError) return MEDIA_MESSAGES.broken;
  if (error instanceof DriveError) return MEDIA_MESSAGES.storageDown;
  throw error;
}
