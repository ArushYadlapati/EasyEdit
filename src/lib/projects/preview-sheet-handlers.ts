import { z } from "zod";
import type { DB } from "@/db";
import type { CurrentUser } from "@/lib/access-rules";
import { requireRole, type Actor } from "@/lib/actor";
import { apiRoute } from "@/lib/api-route";
import { PREVIEW_SHEET_BYTES, PreviewSheetPlan } from "@/lib/projects/preview-sheet-plan";
import { PREVIEW_SHEET_BAD_PLAN, PREVIEW_SHEET_TOO_LARGE, readPreviewSheet, readPreviewSheetVersion, savePreviewSheet } from "@/lib/projects/preview-sheets";
import type { ErrorBody } from "@/lib/service-error";
import { projectActor } from "@/lib/spaces/access";

// Authentication only: the role comes from the project's space, and the service checks it.
export type PreviewSheetHandlerDeps = { db: () => DB; auth: (req: Request) => Promise<CurrentUser | Response> };
export type PreviewSheetRouteContext = { params: Promise<{ id: string }> };

// Versions are Postgres integers.
const versionParam = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(0).max(2_147_483_647));

const refuse = (status: number, body: ErrorBody) => Response.json(body, { status });

// A person acting in the space the project belongs to. A project they cannot see answers as an unknown one does.
async function actorFor(deps: PreviewSheetHandlerDeps, req: Request, id: string): Promise<Actor | Response> {
  const user = await deps.auth(req);
  if (user instanceof Response) return user;
  const actor = await projectActor(deps.db(), user, id);
  return actor ?? refuse(404, { code: "NOT_FOUND", message: `Project "${id}" not found` });
}

// The plan in the address, read as JSON; null when there is none or it does not hold together.
function planOf(req: Request): PreviewSheetPlan | null {
  const text = new URL(req.url).searchParams.get("plan");
  if (text === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const plan = PreviewSheetPlan.safeParse(value);
  return plan.success ? plan.data : null;
}

// /api/projects/<id>/preview-sheet, beside the thumbnail's route and with its rules: any member of the space reads the
// sheet, an editor stores one.
export function makePreviewSheetHandlers(deps: PreviewSheetHandlerDeps) {
  return {
    // The stored sheet as a picture. Never kept by the browser: it changes with every saved version.
    get: apiRoute(async (req: Request, ctx: PreviewSheetRouteContext): Promise<Response> => {
      const { id } = await ctx.params;
      const actor = await actorFor(deps, req, id);
      if (actor instanceof Response) return actor;
      const stored = await readPreviewSheet(deps.db(), actor, id);
      if (!stored) return refuse(404, { code: "NOT_FOUND", message: `Project "${id}" not found` });
      return new Response(stored.jpeg, {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff" },
      });
    }),

    // /preview-sheet/version: which version the stored sheet shows, { version } with null for none, and none of its
    // bytes. Never kept by the browser either.
    version: apiRoute(async (req: Request, ctx: PreviewSheetRouteContext): Promise<Response> => {
      const { id } = await ctx.params;
      const actor = await actorFor(deps, req, id);
      if (actor instanceof Response) return actor;
      const stored = await readPreviewSheetVersion(deps.db(), actor, id);
      if (!stored) return refuse(404, { code: "NOT_FOUND", message: `Project "${id}" not found` });
      return Response.json(stored, { headers: { "Cache-Control": "private, no-cache" } });
    }),

    // PUT ?v=<version>&plan=<the plan as JSON>, the JPEG as the body. The plan is only numbers, so nothing a person
    // wrote is in the address. The role, the version, the plan and a declared length over the limit are all refused
    // before the body is read; the service checks the role, the size, the type and the plan again.
    put: apiRoute(async (req: Request, ctx: PreviewSheetRouteContext): Promise<Response> => {
      const { id } = await ctx.params;
      const actor = await actorFor(deps, req, id);
      if (actor instanceof Response) return actor;
      requireRole(actor, "editor");
      const v = versionParam.safeParse(new URL(req.url).searchParams.get("v"));
      if (!v.success) return refuse(400, { code: "INVALID", message: "v must be a non-negative integer" });
      const plan = planOf(req);
      if (!plan) return refuse(400, { code: "INVALID", message: PREVIEW_SHEET_BAD_PLAN });
      const length = req.headers.get("content-length");
      if (length !== null && Number(length) > PREVIEW_SHEET_BYTES) return refuse(400, { code: "LIMIT_EXCEEDED", message: PREVIEW_SHEET_TOO_LARGE });
      const jpeg = new Uint8Array(await req.arrayBuffer());
      const { saved } = await savePreviewSheet(deps.db(), actor, id, v.data, jpeg, plan);
      return Response.json({ saved });
    }),
  };
}
