import "server-only";
import { z } from "zod";
import type { DB } from "@/db";
import type { CurrentUser } from "@/lib/access-rules";
import { apiRoute } from "@/lib/api-route";
import { checkAppBudget } from "@/lib/app-budget";
import type { DriveClient } from "@/lib/drive/client";
import { SPACE_NOT_FOUND_BODY, withDriveErrors } from "@/lib/media/handlers";
import { ServiceError } from "@/lib/service-error";
import { actorIn, spaceQuery } from "@/lib/spaces/access";
import { findStock, stockById, type Found } from "./agent";
import type { StockKeys } from "./config";
import { importStock } from "./import";
import { STOCK_KINDS, STOCK_MESSAGES, STOCK_PAGES, STOCK_QUERY_CHARS, STOCK_SOURCES, type StockKind, type StockResult, type StockSource } from "./types";

export type StockHandlerDeps = {
  auth: (req: Request) => Promise<CurrentUser | Response>;
  keys: () => StockKeys;
  fetch?: typeof fetch;
  db: () => DB;
  drive: (db: DB, spaceId: string) => Promise<DriveClient | null>;
  origin: () => string;
};

export const NO_SPACE_STORAGE = "This space has no storage connected, so stock can't be added to it. Connect Google Drive in the space's settings.";
const addBody = z.object({ id: z.string().min(1).max(80) });

const refused = (found: Extract<Found<unknown>, { ok: false }>) =>
  new ServiceError("PLATFORM_REFUSED", found.message === STOCK_MESSAGES.busy ? 429 : 502, found.message || STOCK_MESSAGES.failed);

export function makeStockHandlers(deps: StockHandlerDeps) {
  return {
    // GET /api/stock?kind=video|image|music|sound&q=<words>&page=<n>[&source=<source>]: a page of a search of every
    // stock source this server has for the kind (or the one named), for a signed-in person. Only the words and the page
    // go to the sources: nothing about who asks. A kind with no source here answers no items and no sources.
    search: apiRoute(async (req: Request): Promise<Response> => {
      const user = await deps.auth(req);
      if (user instanceof Response) return user;
      const params = new URL(req.url).searchParams;
      const kind = params.get("kind");
      if (!(STOCK_KINDS as readonly string[]).includes(kind ?? "")) throw new ServiceError("INVALID", 400, `kind must be one of ${STOCK_KINDS.join(", ")}`);
      const source = params.get("source") || undefined;
      if (source !== undefined && !(STOCK_SOURCES as readonly string[]).includes(source)) throw new ServiceError("INVALID", 400, `source must be one of ${STOCK_SOURCES.join(", ")}`);
      const query = (params.get("q") ?? "").trim();
      if (query.length > STOCK_QUERY_CHARS) throw new ServiceError("INVALID", 400, `q must be at most ${STOCK_QUERY_CHARS} characters`);
      const page = Number(params.get("page") ?? "1");
      if (!Number.isInteger(page) || page < 1 || page > STOCK_PAGES) throw new ServiceError("INVALID", 400, `page must be a whole number from 1 to ${STOCK_PAGES}`);

      const found = await findStock({ keys: deps.keys(), fetch: deps.fetch }, kind as StockKind, query, page, source as StockSource | undefined);
      if (!found.ok) throw refused(found);
      // The same search again within ten minutes is answered by the browser's own copy: the sources count every request.
      return Response.json(found.value satisfies StockResult, { headers: { "cache-control": "private, max-age=600" } });
    }),

    // POST /api/stock/add?space=<id> { id }: a result put into the space's library by this server, as an upload of the
    // person's own (an editor of the space), counted against their daily uploads. The result is looked up again at its
    // source by its id, so the browser never names a file to fetch. Answers the library entry.
    add: apiRoute(async (req: Request): Promise<Response> => {
      const user = await deps.auth(req);
      if (user instanceof Response) return user;
      const spaceId = spaceQuery(req);
      const db = deps.db();
      const actor = spaceId ? await actorIn(db, user, spaceId) : null;
      if (!actor) return Response.json(SPACE_NOT_FOUND_BODY, { status: 404 });
      const parsed = addBody.safeParse(await req.json().catch(() => null));
      if (!parsed.success) throw new ServiceError("INVALID", 400, "Send the stock id to add.");

      return withDriveErrors(async () => {
        const drive = await deps.drive(db, actor.spaceId);
        if (!drive) throw new ServiceError("NO_STORAGE", 409, NO_SPACE_STORAGE);
        const found = await stockById({ keys: deps.keys(), fetch: deps.fetch }, parsed.data.id);
        if (!found.ok) throw new ServiceError("INVALID", 400, found.message);
        const { asset, reused } = await importStock(
          { db, drive, origin: deps.origin(), fetch: deps.fetch, checkNew: () => checkAppBudget(db, actor.userId, "upload") },
          actor,
          found.value,
        );
        return Response.json({ asset, reused, credit: found.value.credit }, { status: reused ? 200 : 201 });
      });
    }),
  };
}
