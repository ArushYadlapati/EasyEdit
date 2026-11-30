import { describe, expect, it } from "vitest";
import { addStock, searchStock } from "@/lib/stock/client";
import { STOCK_MESSAGES, type StockItem } from "@/lib/stock/types";

const ITEM: StockItem = {
  id: "pixabay:video:7", source: "pixabay", kind: "video", title: "robot", seconds: 9, width: 1280, height: 720, by: "Ana", byUrl: null,
  license: "Pixabay", credit: null, page: null, thumb: "https://cdn.pixabay.com/video/7.jpg", preview: null, file: "https://cdn.pixabay.com/video/7.mp4", fileName: "robot-pixabay-7.mp4",
};
const answering = (make: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
  const asked: { url: string; init?: RequestInit }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    asked.push({ url, init });
    return make(url, init);
  }) as typeof fetch;
  return { fetchFn, asked };
};

describe("searching", () => {
  it("asks this server, for one source when one is picked, and reads its answer", async () => {
    const { fetchFn, asked } = answering(() => Response.json({ sources: ["pixabay"], items: [ITEM], more: true }));
    expect(await searchStock("video", " robot arm ", 2, null, undefined, fetchFn)).toEqual({ ok: true, result: { sources: ["pixabay"], items: [ITEM], more: true } });
    expect(asked[0].url).toBe("/api/stock?kind=video&q=robot+arm&page=2");
    await searchStock("image", "", 1, "openverse", undefined, fetchFn);
    expect(asked[1].url).toBe("/api/stock?kind=image&q=&page=1&source=openverse");
  });

  it("gives the server's sentence for a refusal, and its own when there is none or no answer", async () => {
    const busy = answering(() => Response.json({ code: "PLATFORM_REFUSED", message: STOCK_MESSAGES.busy }, { status: 429 }));
    expect(await searchStock("video", "x", 1, null, undefined, busy.fetchFn)).toEqual({ ok: false, message: STOCK_MESSAGES.busy });
    const broken = answering(() => new Response("<html>", { status: 500 }));
    expect(await searchStock("video", "x", 1, null, undefined, broken.fetchFn)).toEqual({ ok: false, message: STOCK_MESSAGES.failed });
    const offline = answering(() => Promise.reject(new TypeError("offline")));
    expect(await searchStock("video", "x", 1, null, undefined, offline.fetchFn)).toEqual({ ok: false, message: STOCK_MESSAGES.failed });
  });
});

describe("adding", () => {
  it("asks this server to add the result to the space by its id only, and answers the library's entry", async () => {
    const asset = { id: "a1" };
    const { fetchFn, asked } = answering(() => Response.json({ asset, reused: false, credit: null }, { status: 201 }));
    expect(await addStock("s 1", ITEM, fetchFn)).toEqual({ ok: true, asset });
    expect(asked[0].url).toBe("/api/stock/add?space=s+1");
    expect(asked[0].init).toMatchObject({ method: "POST", body: JSON.stringify({ id: "pixabay:video:7" }) });
  });

  it("gives the server's sentence when it refuses, and its own otherwise", async () => {
    const noDrive = answering(() => Response.json({ code: "NO_STORAGE", message: "No storage." }, { status: 409 }));
    expect(await addStock("s1", ITEM, noDrive.fetchFn)).toEqual({ ok: false, message: "No storage." });
    const offline = answering(() => Promise.reject(new TypeError("offline")));
    expect(await addStock("s1", ITEM, offline.fetchFn)).toEqual({ ok: false, message: STOCK_MESSAGES.fileFailed });
  });
});
