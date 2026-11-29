import { getDb } from "@/db";
import { requireUserApi } from "@/lib/access";
import { appBaseUrl } from "@/lib/connector/config";
import { storageFor } from "@/lib/spaces/storage";
import { stockKeys } from "@/lib/stock/config";
import { makeStockHandlers } from "@/lib/stock/handlers";

// The server fetches the file from its source and sends it to the space's Drive: a minute is room for a large clip.
export const maxDuration = 60;

const handlers = makeStockHandlers({ auth: (req) => requireUserApi(req, "viewer"), keys: () => stockKeys(), db: getDb, drive: storageFor, origin: appBaseUrl });

export const POST = handlers.add;
