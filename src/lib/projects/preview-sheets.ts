import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { rowsOf, type DB } from "@/db";
import { projects } from "@/db/schema";
import { requireRole, type Actor } from "@/lib/actor";
import { PREVIEW_SHEET_BYTES, PreviewSheetPlan } from "@/lib/projects/preview-sheet-plan";
import { isJpeg } from "@/lib/projects/thumbnails";
import { ServiceError } from "@/lib/service-error";

// Each project's contact sheet: one JPEG of small frames of a saved version, drawn by an editor's browser, with the
// plan of which frames it shows. An AI agent reads it to see what the project looks like.

export const PREVIEW_SHEET_NOT_JPEG = "A contact sheet must be a JPEG.";
export const PREVIEW_SHEET_TOO_LARGE = `A contact sheet can be at most ${PREVIEW_SHEET_BYTES / 1024} KB.`;
export const PREVIEW_SHEET_BAD_PLAN = "A contact sheet needs its plan: the frame rate, the columns, the frames in time order and which are at markers.";

// Keeps the sheet only if the project is live, the sheet is newer than the stored one, and its version is not past the
// project's. It never touches the version, who changed the project or when, the op log or the dashboard picture.
// Bytes equal to the stored ones are left where they are, so a newer version that looks the same writes no new copy.
export async function savePreviewSheet(
  db: DB,
  actor: Actor,
  id: string,
  version: number,
  jpeg: Uint8Array<ArrayBuffer>,
  plan: unknown,
): Promise<{ saved: boolean }> {
  requireRole(actor, "editor");
  if (jpeg.byteLength > PREVIEW_SHEET_BYTES) throw new ServiceError("LIMIT_EXCEEDED", 400, PREVIEW_SHEET_TOO_LARGE);
  if (!isJpeg(jpeg)) throw new ServiceError("INVALID", 400, PREVIEW_SHEET_NOT_JPEG);
  const parsed = PreviewSheetPlan.safeParse(plan);
  if (!parsed.success) throw new ServiceError("INVALID", 400, PREVIEW_SHEET_BAD_PLAN);
  const result = await db.execute(sql`
    update projects
    set preview_sheet = case when preview_sheet = ${jpeg}::bytea then preview_sheet else ${jpeg}::bytea end,
        preview_sheet_version = ${version}::integer,
        preview_sheet_frames = ${JSON.stringify(parsed.data)}::jsonb
    where id = ${id}::text and space_id = ${actor.spaceId}::text and deleted_at is null
      and coalesce(preview_sheet_version, -1) < ${version}::integer and ${version}::integer <= version
    returning id
  `);
  return { saved: rowsOf(result).length > 0 };
}

// Which version the stored sheet shows, without its bytes: null inside when the project has none, and null for a
// project that is deleted or unknown. An editor's tab asks before it draws a version it heard of from elsewhere (an
// agent, a teammate, another tab), and draws and sends nothing when another tab showing the project already has.
export async function readPreviewSheetVersion(db: DB, actor: Actor, id: string): Promise<{ version: number | null } | null> {
  requireRole(actor, "viewer");
  const rows = await db
    .select({ version: projects.previewSheetVersion })
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.spaceId, actor.spaceId), isNull(projects.deletedAt)));
  return rows[0] ?? null;
}

// The stored sheet, the version it was drawn from and its plan, or null when the project has none, is deleted or is
// unknown. A plan that does not hold together is read as none, and the picture is still handed over. The only read of
// the bytes.
export async function readPreviewSheet(
  db: DB,
  actor: Actor,
  id: string,
): Promise<{ jpeg: Uint8Array<ArrayBuffer>; version: number; plan: PreviewSheetPlan | null } | null> {
  requireRole(actor, "viewer");
  const rows = await db
    .select({ jpeg: projects.previewSheet, version: projects.previewSheetVersion, plan: projects.previewSheetFrames })
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.spaceId, actor.spaceId), isNull(projects.deletedAt), isNotNull(projects.previewSheet)));
  const row = rows[0];
  if (!row?.jpeg || row.version === null) return null;
  const plan = PreviewSheetPlan.safeParse(row.plan);
  return { jpeg: row.jpeg, version: row.version, plan: plan.success ? plan.data : null };
}
