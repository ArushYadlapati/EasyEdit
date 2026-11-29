import { z } from "zod";
import type { DB } from "@/db";
import type { CurrentUser } from "@/lib/access-rules";
import { requireRole } from "@/lib/actor";
import { apiRoute } from "@/lib/api-route";
import { unpackBytes } from "@/lib/color/cube";
import { LIMITS } from "@/lib/limits";
import { actorIn, assetActor, spaceQuery } from "@/lib/spaces/access";
import { measuredAssetIds, saveAnalysis } from "./service";

// PUT /api/media/<id>/analysis: an editor's browser saves what it measured in a file of the library (with a video's
// sheet of frames as base64 JPEG), or why it couldn't. GET /api/media/analysis?space=<id>: the files of the space
// already measured by this version of the app, so a browser measures only the rest.

export type AnalysisHandlerDeps = { db: () => DB; auth: (req: Request) => Promise<CurrentUser | Response> };
export type AnalysisRouteContext = { params: Promise<{ id: string }> };

const SHEET_TEXT_CHARS = Math.ceil(LIMITS.styleSheetBytes / 3) * 4;
// The sheet, plus room for the measurements: a long song's beats and a second-by-second loudness are tens of KB.
const BODY_BYTES = SHEET_TEXT_CHARS + 256 * 1024;
const body = z.union([z.strictObject({ analysis: z.unknown(), sheet: z.string().optional() }), z.strictObject({ failed: z.string().max(2000) })]);
const invalid = (message: string) => Response.json({ code: "INVALID", message }, { status: 400 });
const notFound = (message: string) => Response.json({ code: "NOT_FOUND", message }, { status: 404 });

export function makeAnalysisHandlers(deps: AnalysisHandlerDeps) {
  return {
    save: apiRoute(async (req: Request, ctx: AnalysisRouteContext): Promise<Response> => {
      const user = await deps.auth(req);
      if (user instanceof Response) return user;
      const { id } = await ctx.params;
      const db = deps.db();
      const actor = await assetActor(db, user, id);
      if (!actor) return notFound("That file is not in the media library.");
      requireRole(actor, "editor");
      const length = req.headers.get("content-length");
      if (length !== null && Number(length) > BODY_BYTES) return invalid("These measurements are too big.");
      let json: unknown;
      try {
        json = await req.json();
      } catch {
        return invalid("Body must be valid JSON");
      }
      const parsed = body.safeParse(json);
      if (!parsed.success) return invalid("Those aren't measurements of a file.");
      if ("failed" in parsed.data) {
        await saveAnalysis(db, actor, id, { failed: parsed.data.failed });
        return Response.json({ ok: true });
      }
      const text = parsed.data.sheet;
      if (text !== undefined && text.length > SHEET_TEXT_CHARS) return invalid("The sheet of frames is too big.");
      const sheet = text === undefined ? null : unpackBytes(text);
      if (text !== undefined && sheet === null) return invalid("The sheet of frames isn't base64.");
      await saveAnalysis(db, actor, id, { analysis: parsed.data.analysis, sheet: sheet as Uint8Array<ArrayBuffer> | null });
      return Response.json({ ok: true });
    }),

    measured: apiRoute(async (req: Request): Promise<Response> => {
      const user = await deps.auth(req);
      if (user instanceof Response) return user;
      const spaceId = spaceQuery(req);
      const actor = spaceId ? await actorIn(deps.db(), user, spaceId) : null;
      if (!actor) return notFound("Space not found");
      return Response.json({ assetIds: await measuredAssetIds(deps.db(), actor) });
    }),
  };
}
