import { getDb } from "@/db";
import { requireUserApi } from "@/lib/access";
import { makePreviewSheetHandlers } from "@/lib/projects/preview-sheet-handlers";

const handlers = makePreviewSheetHandlers({ db: getDb, auth: (req) => requireUserApi(req, "viewer") });

export const GET = handlers.get;
export const PUT = handlers.put;
