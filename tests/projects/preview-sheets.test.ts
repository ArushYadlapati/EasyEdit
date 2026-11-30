import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { rowsOf, type DB } from "@/db";
import type { Actor } from "@/lib/actor";
import type { Role } from "@/lib/allowlist/service";
import { PREVIEW_SHEET_BYTES, PreviewSheetPlan } from "@/lib/projects/preview-sheet-plan";
import { PREVIEW_SHEET_BAD_PLAN, PREVIEW_SHEET_NOT_JPEG, PREVIEW_SHEET_TOO_LARGE, readPreviewSheet, savePreviewSheet } from "@/lib/projects/preview-sheets";
import { applyProjectOps, createProject, deleteProject, duplicateProject, getProject } from "@/lib/projects/service";
import { DEFAULT_TRANSFORM, type OpInput } from "@/lib/timeline";
import { testActor } from "../helpers/actor";
import { makeTestDb } from "../helpers/db";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PLAN: PreviewSheetPlan = { fps: 30, columns: 3, frames: [0, 30, 60, 75], markers: [60] };

// n bytes that start like a JPEG.
function jpegOf(n: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(n);
  bytes.set([0xff, 0xd8, 0xff]);
  return bytes;
}

// The same, the rest from a small seeded generator, so Postgres cannot compress them and stores them out of line.
function noise(n: number, seed: number): Uint8Array<ArrayBuffer> {
  const bytes = jpegOf(n);
  let state = seed >>> 0;
  for (let i = 3; i < n; i++) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    bytes[i] = state >>> 24;
  }
  return bytes;
}

const as = (role: Role, userId = `u-${role}`): Actor => testActor({ userId, email: `${userId}@gmail.com`, role });
const editor = as("editor");
const viewer = as("viewer");

function textClip(id: string, start: number) {
  return {
    id,
    type: "text",
    start,
    duration: 30,
    transform: { ...DEFAULT_TRANSFORM },
    text: "hi",
    style: { fontFamily: "Inter", fontSize: 64, fontWeight: 700, color: "#fff", align: "center" },
  } as Extract<OpInput, { op: "add_clip" }>["clip"];
}

// A project at version 2: created, then two edits.
async function projectAtVersion2(db: DB): Promise<string> {
  const { id } = await createProject(db, editor, { name: "Qual recap", format: "short_9x16" });
  for (const [baseVersion, clipId, start] of [[0, "c1", 0], [1, "c2", 60]] as const) {
    await applyProjectOps(db, editor, { projectId: id, baseVersion, ops: [{ op: "add_clip", trackId: "t1", clip: textClip(clipId, start) }] });
  }
  return id;
}

describe("a contact sheet's plan", () => {
  it("is its frame rate, its columns, its frames in time order and which of them are at markers", () => {
    expect(PreviewSheetPlan.safeParse(PLAN).success).toBe(true);
    expect(PreviewSheetPlan.safeParse({ fps: 30, columns: 1, frames: [0], markers: [] }).success).toBe(true);
    const twelve = Array.from({ length: 12 }, (_, i) => i * 10);
    expect(PreviewSheetPlan.safeParse({ fps: 60, columns: 4, frames: twelve, markers: twelve }).success).toBe(true);
  });

  it("refuses frames out of order or twice, too many, none, a marker that is not a frame, and anything extra", () => {
    const bad: unknown[] = [
      { ...PLAN, frames: [0, 60, 30, 75] },
      { ...PLAN, frames: [0, 30, 30, 75], markers: [] },
      { ...PLAN, frames: Array.from({ length: 13 }, (_, i) => i), markers: [] },
      { ...PLAN, frames: [], markers: [] },
      { ...PLAN, frames: [0, 1.5], columns: 2, markers: [] },
      { ...PLAN, frames: [-1, 4], columns: 2, markers: [] },
      { ...PLAN, markers: [61] },
      { ...PLAN, markers: [60, 30] },
      { ...PLAN, columns: 5 },
      { ...PLAN, columns: 0 },
      { fps: 30, columns: 3, frames: [0, 30], markers: [] },
      { ...PLAN, fps: 0 },
      { ...PLAN, fps: 29.97 },
      { ...PLAN, name: "x" },
      { fps: 30, columns: 3, frames: [0, 30, 60] },
      { ...PLAN, stills: [61] },
      { ...PLAN, stills: [60, 30] },
      { ...PLAN, missing: [1] },
      { ...PLAN, missing: [0, 0] },
      { ...PLAN, stills: null },
      null,
      "plan",
    ];
    for (const plan of bad) expect(PreviewSheetPlan.safeParse(plan).success, JSON.stringify(plan)).toBe(false);
  });

  it("may say which frames show a file's library still in place of that moment, and which a clip drawn as a plain block", () => {
    const plan = { ...PLAN, stills: [0, 60], missing: [30] };
    expect(PreviewSheetPlan.safeParse(plan)).toMatchObject({ success: true, data: plan });
    // A plan from before they were kept has neither, and means none.
    expect(PreviewSheetPlan.parse(PLAN)).toEqual(PLAN);
  });
});

describe("project contact sheets", () => {
  it("an editor saves a sheet with its plan, and any member reads both back", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    expect(await readPreviewSheet(db, viewer, id)).toBeNull();
    expect(await savePreviewSheet(db, editor, id, 2, JPEG, PLAN)).toEqual({ saved: true });
    const read = await readPreviewSheet(db, viewer, id);
    expect(read).toMatchObject({ version: 2, plan: PLAN });
    expect([...read!.jpeg]).toEqual([...JPEG]);
  });

  it("the frames that show a stand-in are kept with the plan and read back", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    const plan: PreviewSheetPlan = { ...PLAN, stills: [30], missing: [0, 75] };
    expect(await savePreviewSheet(db, editor, id, 2, JPEG, plan)).toEqual({ saved: true });
    expect((await readPreviewSheet(db, viewer, id))?.plan).toEqual(plan);
  });

  it("an older sheet never replaces a newer one, and the same version is written once", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    const early: PreviewSheetPlan = { fps: 30, columns: 1, frames: [0], markers: [] };
    expect(await savePreviewSheet(db, editor, id, 1, jpegOf(10), early)).toEqual({ saved: true });
    expect(await savePreviewSheet(db, editor, id, 2, JPEG, PLAN)).toEqual({ saved: true });
    expect(await savePreviewSheet(db, editor, id, 1, jpegOf(10), early)).toEqual({ saved: false });
    // Another editor's sheet of the same version.
    expect(await savePreviewSheet(db, as("editor", "u-other"), id, 2, jpegOf(20), early)).toEqual({ saved: false });
    const read = await readPreviewSheet(db, viewer, id);
    expect(read).toMatchObject({ version: 2, plan: PLAN });
    expect([...read!.jpeg]).toEqual([...JPEG]);
  });

  it("a sheet of a version the project has not reached is not kept", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    expect(await savePreviewSheet(db, editor, id, 3, JPEG, PLAN)).toEqual({ saved: false });
    expect(await readPreviewSheet(db, viewer, id)).toBeNull();
  });

  it("saving a sheet changes neither the version, who changed the project or when, nor its dashboard picture", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    const before = (await getProject(db, viewer, id))!;
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await savePreviewSheet(db, editor, id, 2, JPEG, PLAN)).toEqual({ saved: true });
    const after = (await getProject(db, viewer, id))!;
    expect(after).toEqual({ ...before, previewSheetVersion: 2 });
    expect(before.previewSheetVersion).toBeNull();
    expect(rowsOf(await db.execute(sql`select count(*)::int as n from project_ops where project_id = ${id}`))).toEqual([{ n: 2 }]);
  });

  it("a deleted or missing project takes no sheet and serves none, and deleting drops the one it had", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    expect(await savePreviewSheet(db, editor, id, 2, JPEG, PLAN)).toEqual({ saved: true });
    await deleteProject(db, editor, id);
    expect(await readPreviewSheet(db, viewer, id)).toBeNull();
    expect(await savePreviewSheet(db, editor, id, 2, jpegOf(10), PLAN)).toEqual({ saved: false });
    expect(
      rowsOf(await db.execute(sql`select preview_sheet is null and preview_sheet_version is null and preview_sheet_frames is null as gone from projects where id = ${id}`)),
    ).toEqual([{ gone: true }]);
    expect(await savePreviewSheet(db, editor, "nope", 0, JPEG, PLAN)).toEqual({ saved: false });
    expect(await readPreviewSheet(db, viewer, "nope")).toBeNull();
  });

  it("a deleted project that still holds a sheet serves none", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    expect(await savePreviewSheet(db, editor, id, 2, JPEG, PLAN)).toEqual({ saved: true });
    // Deleted without clearing its sheet, as a row deleted some other way would be.
    await db.execute(sql`update projects set deleted_at = now() where id = ${id}`);
    expect(await readPreviewSheet(db, viewer, id)).toBeNull();
  });

  it("a copy of a project starts with no sheet", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    expect(await savePreviewSheet(db, editor, id, 2, JPEG, PLAN)).toEqual({ saved: true });
    const copy = await duplicateProject(db, editor, id);
    expect(await readPreviewSheet(db, viewer, copy.id)).toBeNull();
    expect((await getProject(db, viewer, copy.id))!.previewSheetVersion).toBeNull();
  });

  it("the same sheet for a newer version keeps its stored bytes and takes the new plan", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    const chunk = async () =>
      rowsOf<{ chunk: string | null }>(await db.execute(sql`select pg_column_toast_chunk_id(preview_sheet)::text as chunk from projects where id = ${id}`))[0].chunk;
    const x = noise(50_000, 1);
    expect(await savePreviewSheet(db, editor, id, 0, x, PLAN)).toEqual({ saved: true });
    const first = await chunk();
    // Stored out of line.
    expect(first).not.toBeNull();

    const later: PreviewSheetPlan = { ...PLAN, markers: [] };
    expect(await savePreviewSheet(db, editor, id, 1, x.slice(), later)).toEqual({ saved: true });
    expect(await chunk()).toBe(first);
    const same = await readPreviewSheet(db, viewer, id);
    expect(same).toMatchObject({ version: 1, plan: later });
    expect([...same!.jpeg]).toEqual([...x]);

    expect(await savePreviewSheet(db, editor, id, 2, noise(50_000, 2), PLAN)).toEqual({ saved: true });
    expect(await chunk()).not.toBe(first);
  });

  it("a viewer cannot save a sheet", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    await expect(savePreviewSheet(db, viewer, id, 2, JPEG, PLAN)).rejects.toMatchObject({ code: "FORBIDDEN", message: "Your role doesn't allow this." });
    expect(await readPreviewSheet(db, viewer, id)).toBeNull();
  });

  it("only a JPEG of at most 250 KB with a plan that holds together is kept", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    expect(PREVIEW_SHEET_BYTES).toBe(256_000);
    for (const bytes of [new Uint8Array([0x89, 0x50, 0x4e, 0x47]), new Uint8Array()]) {
      await expect(savePreviewSheet(db, editor, id, 2, bytes, PLAN)).rejects.toMatchObject({ code: "INVALID", message: PREVIEW_SHEET_NOT_JPEG });
    }
    await expect(savePreviewSheet(db, editor, id, 2, jpegOf(256_001), PLAN)).rejects.toMatchObject({ code: "LIMIT_EXCEEDED", message: PREVIEW_SHEET_TOO_LARGE });
    expect(PREVIEW_SHEET_TOO_LARGE).toBe("A contact sheet can be at most 250 KB.");
    await expect(savePreviewSheet(db, editor, id, 2, JPEG, { ...PLAN, frames: [3, 2, 1] })).rejects.toMatchObject({ code: "INVALID", message: PREVIEW_SHEET_BAD_PLAN });
    await expect(savePreviewSheet(db, editor, id, 2, JPEG, "frames")).rejects.toMatchObject({ code: "INVALID", message: PREVIEW_SHEET_BAD_PLAN });
    expect(await readPreviewSheet(db, viewer, id)).toBeNull();
    expect(await savePreviewSheet(db, editor, id, 2, jpegOf(256_000), PLAN)).toEqual({ saved: true });
  });

  it("the role is checked first, then the size, then the type, then the plan", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    await expect(savePreviewSheet(db, viewer, id, 2, new Uint8Array([0x89]), null)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(savePreviewSheet(db, editor, id, 2, new Uint8Array(256_001), null)).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    await expect(savePreviewSheet(db, editor, id, 2, new Uint8Array([0x89]), null)).rejects.toMatchObject({ code: "INVALID", message: PREVIEW_SHEET_NOT_JPEG });
  });

  it("a stored plan that no longer holds together is read as no plan, with the picture still there", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    expect(await savePreviewSheet(db, editor, id, 2, JPEG, PLAN)).toEqual({ saved: true });
    await db.execute(sql`update projects set preview_sheet_frames = '{"frames":"?"}'::jsonb where id = ${id}`);
    const read = await readPreviewSheet(db, viewer, id);
    expect(read).toMatchObject({ version: 2, plan: null });
    expect([...read!.jpeg]).toEqual([...JPEG]);
  });

  it("another space's member neither saves nor reads it", async () => {
    const db = await makeTestDb();
    const id = await projectAtVersion2(db);
    const outsider = testActor({ userId: "u-out", email: "out@gmail.com", role: "admin", spaceId: "team_other" });
    expect(await savePreviewSheet(db, outsider, id, 2, JPEG, PLAN)).toEqual({ saved: false });
    expect(await savePreviewSheet(db, editor, id, 2, JPEG, PLAN)).toEqual({ saved: true });
    expect(await readPreviewSheet(db, outsider, id)).toBeNull();
  });
});
