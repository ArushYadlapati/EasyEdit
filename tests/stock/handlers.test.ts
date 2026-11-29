import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/lib/access-rules";
import type { DB } from "@/db";
import type { DriveClient } from "@/lib/drive/client";
import { makeStockHandlers, NO_SPACE_STORAGE } from "@/lib/stock/handlers";
import { STOCK_MESSAGES } from "@/lib/stock/types";

vi.mock("server-only", () => ({}));
const { importStock, actorIn, checkAppBudget } = vi.hoisted(() => ({ importStock: vi.fn(), actorIn: vi.fn(), checkAppBudget: vi.fn() }));
vi.mock("@/lib/stock/import", () => ({ importStock }));
vi.mock("@/lib/spaces/access", async (original) => ({ ...(await original<typeof import("@/lib/spaces/access")>()), actorIn }));
vi.mock("@/lib/app-budget", () => ({ checkAppBudget }));

const USER = { id: "u1", name: "Sam" } as unknown as CurrentUser;
const ACTOR = { userId: "u1", spaceId: "s1", role: "editor" };
const DRIVE = {} as DriveClient;
const PIXABAY_VIDEO = {
  id: 7,
  pageURL: "https://pixabay.com/videos/id-7/",
  tags: "robot, arm",
  duration: 9,
  videos: { medium: { url: "https://cdn.pixabay.com/video/7_medium.mp4", width: 1280, height: 720, thumbnail: "https://cdn.pixabay.com/video/7_medium.jpg" } },
  user: "Ana",
  user_id: 3,
};

beforeEach(() => {
  importStock.mockReset();
  actorIn.mockReset();
  checkAppBudget.mockReset();
  actorIn.mockResolvedValue(ACTOR);
});

function setUp(options: { keys?: { pixabay: string | null; pexels: string | null }; signedIn?: boolean; drive?: DriveClient | null; answer?: (url: URL) => Response | Promise<Response> } = {}) {
  const asked: string[] = [];
  const handlers = makeStockHandlers({
    auth: async () => (options.signedIn === false ? Response.json({ code: "UNAUTHENTICATED" }, { status: 401 }) : USER),
    keys: () => options.keys ?? { pixabay: "the-key", pexels: null },
    db: () => ({}) as DB,
    drive: async () => (options.drive === undefined ? DRIVE : options.drive),
    origin: () => "https://app.test",
    fetch: (async (input: string) => {
      const url = new URL(input);
      asked.push(`${url.hostname}${url.pathname}`);
      if (options.answer) return options.answer(url);
      return url.hostname === "pixabay.com" ? Response.json({ totalHits: 100, hits: [PIXABAY_VIDEO] }) : Response.json({ page_count: 1, results: [] });
    }) as typeof fetch,
  });
  const get = (query: string) => handlers.search(new Request(`https://app.test/api/stock${query}`));
  const add = (body: unknown, space = "s1") =>
    handlers.add(new Request(`https://app.test/api/stock/add?space=${space}`, { method: "POST", headers: { "content-type": "application/json", origin: "https://app.test" }, body: JSON.stringify(body) }));
  return { get, add, asked };
}

describe("GET /api/stock", () => {
  it("searches every source the server has for the kind, and answers the items and those sources", async () => {
    const { get, asked } = setUp();
    const response = await get("?kind=video&q=robot%20arm&page=2");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sources: ["pixabay"], more: true, items: [{ id: "pixabay:video:7", source: "pixabay", kind: "video", seconds: 9, by: "Ana" }] });
    expect(asked).toEqual(["pixabay.com/api/videos/"]);
    expect(response.headers.get("cache-control")).toBe("private, max-age=600");
  });

  it("never sends a key, or anything about the person, to the browser", async () => {
    const { get } = setUp();
    const text = await (await get("?kind=image")).text();
    expect(text).not.toContain("the-key");
    expect(text).not.toMatch(/u1|Sam/);
  });

  it("searches Openverse with no key at all, and answers no sources for a kind none of the server's sources has", async () => {
    const { get, asked } = setUp({ keys: { pixabay: null, pexels: null } });
    expect(await (await get("?kind=music")).json()).toEqual({ sources: ["openverse"], items: [], more: false });
    expect(asked).toEqual(["api.openverse.org/v1/audio/"]);
    expect(await (await get("?kind=video")).json()).toEqual({ sources: [], items: [], more: false });
    expect(asked).toHaveLength(1);
  });

  it("asks only the source named", async () => {
    const { get, asked } = setUp();
    expect(await (await get("?kind=image&source=openverse")).json()).toMatchObject({ sources: ["openverse"] });
    expect(asked).toEqual(["api.openverse.org/v1/images/"]);
  });

  it("is for signed-in people only", async () => {
    const { get, asked } = setUp({ signedIn: false });
    expect([(await get("?kind=video")).status, asked]).toEqual([401, []]);
  });

  it("refuses a kind, source, words or a page it does not take", async () => {
    const { get, asked } = setUp();
    for (const query of ["", "?kind=audio", "?kind=video&source=unsplash", `?kind=video&q=${"a".repeat(101)}`, "?kind=video&page=0", "?kind=video&page=41", "?kind=video&page=1.5"]) {
      const response = await get(query);
      expect([query, response.status, (await response.json()).code]).toEqual([query, 400, "INVALID"]);
    }
    expect(asked).toEqual([]);
  });

  it("says so plainly when the sources are busy or can't be reached", async () => {
    const busy = await setUp({ answer: () => new Response("", { status: 429 }) }).get("?kind=video");
    expect([busy.status, (await busy.json()).message]).toEqual([429, STOCK_MESSAGES.busy]);
    const down = await setUp({ answer: () => Promise.reject(new Error("the-key leaked?")) }).get("?kind=video");
    expect([down.status, await down.json()]).toEqual([502, { code: "PLATFORM_REFUSED", message: STOCK_MESSAGES.failed }]);
  });
});

describe("POST /api/stock/add", () => {
  it("looks the result up again at its source and has the server store it as the person's upload, counted against their uploads", async () => {
    const asset = { id: "a1", name: "robot, arm · Ana · Pixabay" };
    importStock.mockImplementation(async (deps: { checkNew: () => Promise<void> }) => {
      await deps.checkNew();
      return { asset, reused: false };
    });
    const { add, asked } = setUp({ answer: (url) => Response.json({ hits: url.searchParams.get("id") === "7" ? [PIXABAY_VIDEO] : [] }) });
    const response = await add({ id: "pixabay:video:7" });
    expect([response.status, await response.json()]).toEqual([201, { asset, reused: false, credit: null }]);
    expect(asked).toEqual(["pixabay.com/api/videos/"]);
    expect(actorIn).toHaveBeenCalledWith(expect.anything(), USER, "s1");
    const [deps, actor, item] = importStock.mock.calls[0];
    expect(actor).toBe(ACTOR);
    expect(deps).toMatchObject({ drive: DRIVE, origin: "https://app.test" });
    expect(item).toMatchObject({ id: "pixabay:video:7", file: "https://cdn.pixabay.com/video/7_medium.mp4" });
    expect(checkAppBudget).toHaveBeenCalledWith(expect.anything(), "u1", "upload");
  });

  it("answers 200 with the entry the space had already", async () => {
    importStock.mockResolvedValue({ asset: { id: "a1" }, reused: true });
    const { add } = setUp({ answer: () => Response.json({ hits: [PIXABAY_VIDEO] }) });
    expect((await add({ id: "pixabay:video:7" })).status).toBe(200);
  });

  it("is refused outside the person's spaces, without the space's storage, and for an id that is no result", async () => {
    actorIn.mockResolvedValueOnce(null);
    expect((await setUp().add({ id: "pixabay:video:7" }, "elsewhere")).status).toBe(404);
    const noDrive = await setUp({ drive: null }).add({ id: "pixabay:video:7" });
    expect([noDrive.status, (await noDrive.json()).message]).toEqual([409, NO_SPACE_STORAGE]);
    const bad = await setUp().add({ id: "unsplash:image:1" });
    expect(bad.status).toBe(400);
    expect((await setUp().add({})).status).toBe(400);
    const off = await setUp({ keys: { pixabay: null, pexels: null } }).add({ id: "pixabay:video:7" });
    expect((await off.json()).message).toBe("Pixabay isn't set up on this server, so its stock can't be added. Search again.");
    expect(importStock).not.toHaveBeenCalled();
  });

  it("is for signed-in people only", async () => {
    expect((await setUp({ signedIn: false }).add({ id: "pixabay:video:7" })).status).toBe(401);
  });
});
