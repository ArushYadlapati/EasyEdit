import { meetsRole } from "@/lib/access-rules";
import { PREVIEW_SHEET_BYTES } from "@/lib/projects/preview-sheet-plan";
import { readPreviewSheet } from "@/lib/projects/preview-sheets";
import { getProject, type ProjectRecord } from "@/lib/projects/service";
import { isJpeg } from "@/lib/projects/thumbnails";
import { slugFor } from "@/lib/spaces/paths";
import { personalSpacesOpen } from "@/lib/spaces/personal";
import { hasStyle } from "@/lib/style/agent";
import { escapeQuoted } from "@/lib/timeline";
import { projectContext } from "../actors";
import { CURSOR_NEEDS_VERSION, notFoundText, projectChangedWhileReading } from "../errors";
import { isPictureCursor, noPictureText, pictureText, withPictureLine } from "../picture";
import { projectPage } from "../project-text";
import { fail, ok, okWithImages, type SpaceToolContext, type ToolContext, type ToolResult } from "../types";

// The line under a first page's header when the project's space has a saved style, saying how to read it. None for a
// personal space while personal spaces are not offered, since get_editing_guide would refuse it.
async function styleHint(ctx: SpaceToolContext): Promise<string[]> {
  const space = ctx.spaces.find((s) => s.id === ctx.actor.spaceId);
  if (!space || (space.kind === "personal" && !personalSpacesOpen())) return [];
  if (!(await hasStyle(ctx.db, space.id))) return [];
  return [`Style: this space has a saved style. Read it with get_editing_guide and space "${escapeQuoted(slugFor(space))}".`];
}

// The project's contact sheet as a picture after its text, or how to get one drawn when there is none. Only a JPEG no
// bigger than a sheet may be is handed over, as the route that stores it checks; anything else in the database counts
// as no picture. The texts know whether the person may edit, since only an editor's tab draws a sheet.
async function projectPicture(ctx: SpaceToolContext, project: ProjectRecord): Promise<ToolResult> {
  const editorUrl = `${ctx.baseUrl}/editor/${project.id}`;
  const reader = { canEdit: meetsRole(ctx.actor.role, "editor"), now: ctx.now() };
  const sheet = await readPreviewSheet(ctx.db, ctx.actor, project.id);
  if (!sheet || !isJpeg(sheet.jpeg) || sheet.jpeg.byteLength > PREVIEW_SHEET_BYTES) return ok(noPictureText(project, editorUrl, reader));
  const text = pictureText(project, sheet, editorUrl, reader);
  return okWithImages(text, [{ data: Buffer.from(sheet.jpeg).toString("base64"), mimeType: "image/jpeg" }]);
}

// A page after the first is read only at the version the earlier pages came from: lines shift when the project changes,
// so a page from another version could skip clips or show them twice. The picture's cursor is no page: it answers with
// the project's contact sheet, and needs no version. The page that ends a read closes with a line saying the picture
// is there to ask for; a page with more to come still ends with how to read on.
export async function getProjectTool(
  ctx: ToolContext,
  input: { project_id: string; cursor?: number; version?: number },
): Promise<ToolResult> {
  const pc = await projectContext(ctx, input.project_id);
  const project = pc && (await getProject(pc.db, pc.actor, input.project_id));
  if (!pc || !project) return fail(notFoundText(input.project_id));
  if (isPictureCursor(input.cursor)) return projectPicture(pc, project);
  const cursor = input.cursor ?? 0;
  if (cursor > 0) {
    if (input.version === undefined) return fail(CURSOR_NEEDS_VERSION);
    if (input.version !== project.version) return fail(projectChangedWhileReading(project.version));
  }
  const notes = cursor === 0 ? await styleHint(pc) : [];
  return ok(withPictureLine(project, projectPage(project, { cursor, maxChars: ctx.limits.connectorReadChars, notes })));
}
