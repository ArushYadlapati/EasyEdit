import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { rowsOf } from "@/db";
import { projects } from "@/db/schema";
import { makeTestDb } from "../helpers/db";

describe("migration 0029: a project's contact sheet", () => {
  it("projects has three nullable columns for it", async () => {
    const db = await makeTestDb();
    const columns = await db.execute(
      sql`select column_name, data_type, is_nullable from information_schema.columns where table_name = 'projects' and column_name like 'preview_sheet%' order by column_name`,
    );
    expect(rowsOf(columns)).toEqual([
      { column_name: "preview_sheet", data_type: "bytea", is_nullable: "YES" },
      { column_name: "preview_sheet_frames", data_type: "jsonb", is_nullable: "YES" },
      { column_name: "preview_sheet_version", data_type: "integer", is_nullable: "YES" },
    ]);
  });

  it("the migration only adds the three columns", () => {
    const file = readFileSync("drizzle/0029_preview_sheet.sql", "utf8");
    expect(file.split("--> statement-breakpoint").map((s) => s.trim())).toEqual([
      'ALTER TABLE "projects" ADD COLUMN "preview_sheet" "bytea";',
      'ALTER TABLE "projects" ADD COLUMN "preview_sheet_version" integer;',
      'ALTER TABLE "projects" ADD COLUMN "preview_sheet_frames" jsonb;',
    ]);
  });

  it("it is in the journal after 0028, and a project with no sheet reads as none", async () => {
    const { entries } = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8")) as { entries: { tag: string }[] };
    const tags = entries.map((entry) => entry.tag);
    expect(tags.indexOf("0029_preview_sheet")).toBe(tags.indexOf("0028_style") + 1);
    const db = await makeTestDb();
    await db.execute(sql`insert into projects (id, space_id, name, format, doc, created_by, updated_by) values ('p1', 'team_seattle_solvers', 'P', 'short_9x16', '{}', 'u', 'u')`);
    const [row] = await db.select({ sheet: projects.previewSheet, version: projects.previewSheetVersion, frames: projects.previewSheetFrames }).from(projects);
    expect(row).toEqual({ sheet: null, version: null, frames: null });
  });

  it("the deploy guide says to run it before the push, and what fails until it has run", () => {
    const guide = readFileSync("docs/deploy.md", "utf8");
    expect(guide).toContain("**Before deploying the version with the contact sheet for AI agents:** run the migration `0029_preview_sheet` against the production database right before the push");
    expect(guide).toContain("It only adds three nullable columns to `projects` (`preview_sheet`, `preview_sheet_version`, `preview_sheet_frames`)");
  });
});
