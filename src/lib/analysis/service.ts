import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { DB } from "@/db";
import { assetAnalysis, assets } from "@/db/schema";
import { requireRole, type Actor } from "@/lib/actor";
import { LIMITS } from "@/lib/limits";
import { libraryAsset } from "@/lib/media/service";
import { ServiceError } from "@/lib/service-error";
import { ANALYZER_VERSION, MediaAnalysis } from "./types";

// Keeping and reading what browsers measured in the files of a space's media library (src/lib/analysis/types.ts).

const FAILURE_MAX_CHARS = 2000;
const invalid = (message: string) => new ServiceError("INVALID", 400, message);
const JPEG = [0xff, 0xd8, 0xff];

export type SaveAnalysisInput = { analysis: unknown; sheet: Uint8Array<ArrayBuffer> | null } | { failed: string };

// Keeps what a browser measured in a finished video or audio file of the actor's library, or why it couldn't, in
// place of anything kept for it before. Editors only. The measurements must be of this kind of file and fit its
// length; a sheet of frames, only for a video whose measurements plan one, must be a JPEG no bigger than a style's.
export async function saveAnalysis(db: DB, actor: Actor, assetId: string, input: SaveAnalysisInput): Promise<void> {
  requireRole(actor, "editor");
  const asset = await libraryAsset(db, actor, assetId);
  if (asset.status !== "ready" || (asset.kind !== "video" && asset.kind !== "audio")) throw invalid("Only a finished video or audio file can be measured.");
  const now = new Date();
  const row = { assetId, spaceId: actor.spaceId, createdBy: actor.userId, createdAt: now, updatedAt: now };

  if ("failed" in input) {
    const failure = input.failed.trim().slice(0, FAILURE_MAX_CHARS) || "It couldn't be measured.";
    await db
      .insert(assetAnalysis)
      .values({ ...row, version: ANALYZER_VERSION, analysis: null, sheet: null, failure })
      .onConflictDoUpdate({ target: assetAnalysis.assetId, set: { version: ANALYZER_VERSION, analysis: null, sheet: null, failure, updatedAt: now } });
    await dropIfRemoved(db, assetId);
    return;
  }

  const parsed = MediaAnalysis.safeParse(input.analysis);
  if (!parsed.success) throw invalid(`These measurements don't check: ${parsed.error.issues[0]?.message ?? "not valid"}.`);
  const analysis = parsed.data;
  if (analysis.version > ANALYZER_VERSION) throw invalid("These measurements are from a newer version of the app. Reload the page.");
  if (analysis.kind !== asset.kind) throw invalid(`The file is ${asset.kind === "video" ? "a video" : "audio"}.`);
  if (analysis.kind === "audio" && analysis.picture !== null) throw invalid("Audio has no picture.");
  if (asset.durationMs !== null && analysis.seconds > asset.durationMs / 1000 + 1) throw invalid("These measurements run past the end of the file.");
  const { sheet } = input;
  if (sheet !== null) {
    if (analysis.picture?.sheet == null) throw invalid("A sheet of frames needs measurements that plan one.");
    if (sheet.byteLength > LIMITS.styleSheetBytes) throw invalid("The sheet of frames is too big.");
    if (!JPEG.every((b, i) => sheet[i] === b)) throw invalid("The sheet of frames must be a JPEG.");
  }
  // A plan for a sheet that wasn't sent is kept out, so an agent is never told of frames it can't be shown.
  const kept: MediaAnalysis = sheet === null && analysis.picture ? { ...analysis, picture: { ...analysis.picture, sheet: null } } : analysis;
  await db
    .insert(assetAnalysis)
    .values({ ...row, version: analysis.version, analysis: kept, sheet, failure: null })
    .onConflictDoUpdate({ target: assetAnalysis.assetId, set: { version: analysis.version, analysis: kept, sheet, failure: null, updatedAt: now } });
  await dropIfRemoved(db, assetId);
}

// A file removed while its measurements were being saved keeps none: removing it deleted them before the save landed.
async function dropIfRemoved(db: DB, assetId: string): Promise<void> {
  await db.delete(assetAnalysis).where(and(eq(assetAnalysis.assetId, assetId), sql`exists (select 1 from ${assets} where ${assets.id} = ${assetId} and ${assets.removedAt} is not null)`));
}

// The files of the actor's space that are measured by this version of the app (or couldn't be), so a browser knows
// which are left. Anyone in the space may ask.
export async function measuredAssetIds(db: DB, actor: Actor): Promise<string[]> {
  requireRole(actor, "viewer");
  const rows = await db
    .select({ assetId: assetAnalysis.assetId })
    .from(assetAnalysis)
    .where(and(eq(assetAnalysis.spaceId, actor.spaceId), gte(assetAnalysis.version, ANALYZER_VERSION)));
  return rows.map((r) => r.assetId);
}

export type KeptAnalysis = { analysis: MediaAnalysis | null; failure: string | null; sheet: Uint8Array<ArrayBuffer> | null; measuredAt: Date };

// What is kept for one file of a space, with its sheet of frames when asked for; null when it was never measured. No
// role check: callers have checked the actor already.
export async function loadAnalysis(db: DB, spaceId: string, assetId: string, opts: { sheet: boolean }): Promise<KeptAnalysis | null> {
  const [row] = await db
    .select({
      analysis: assetAnalysis.analysis,
      failure: assetAnalysis.failure,
      measuredAt: assetAnalysis.updatedAt,
      ...(opts.sheet ? { sheet: assetAnalysis.sheet } : {}),
    })
    .from(assetAnalysis)
    .where(and(eq(assetAnalysis.spaceId, spaceId), eq(assetAnalysis.assetId, assetId)));
  if (!row) return null;
  return { analysis: row.analysis ?? null, failure: row.failure, sheet: (row as { sheet?: Uint8Array<ArrayBuffer> | null }).sheet ?? null, measuredAt: row.measuredAt };
}

// A few facts about each measured file, for a list: how many shots, a song's tempo, and whether it was measured at all
// (a file left out was not). Read from inside the kept measurements, so a long song's every beat isn't fetched.
export type AnalysisBrief = { failed: boolean; shots: number | null; bpm: number | null; frames: boolean };
export async function analysisBriefs(db: DB, spaceId: string, assetIds: string[]): Promise<Map<string, AnalysisBrief>> {
  const ids = [...new Set(assetIds)];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      assetId: assetAnalysis.assetId,
      failed: sql<boolean>`${assetAnalysis.failure} is not null`,
      shots: sql<number | null>`(${assetAnalysis.analysis} #>> '{picture,shots,count}')::int`,
      bpm: sql<number | null>`(${assetAnalysis.analysis} #>> '{music,bpm}')::float8`,
      frames: sql<boolean>`${assetAnalysis.sheet} is not null`,
    })
    .from(assetAnalysis)
    .where(and(eq(assetAnalysis.spaceId, spaceId), inArray(assetAnalysis.assetId, ids)));
  return new Map(rows.map((r) => [r.assetId, { failed: Boolean(r.failed), shots: r.shots === null ? null : Number(r.shots), bpm: r.bpm === null ? null : Number(r.bpm), frames: Boolean(r.frames) }]));
}
