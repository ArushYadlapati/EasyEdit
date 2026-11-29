import { getDb } from "@/db";
import { requireUserApi } from "@/lib/access";
import { makeAnalysisHandlers } from "@/lib/analysis/handlers";

const handlers = makeAnalysisHandlers({ db: getDb, auth: (req) => requireUserApi(req, "viewer") });

export const GET = handlers.measured;
