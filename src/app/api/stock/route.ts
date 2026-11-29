import { getDb } from "@/db";
import { requireUserApi } from "@/lib/access";
import { appBaseUrl } from "@/lib/connector/config";
import { storageFor } from "@/lib/spaces/storage";
import { stockKeys } from "@/lib/stock/config";
import { makeStockHandlers } from "@/lib/stock/handlers";

const handlers = makeStockHandlers({ auth: (req) => requireUserApi(req, "viewer"), keys: () => stockKeys(), db: getDb, drive: storageFor, origin: appBaseUrl });

export const GET = handlers.search;
