import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { assets } from "@/db/schema";
import { addMediaTool } from "@/lib/mcp/tools/add-media";
import { searchStockTool } from "@/lib/mcp/tools/search-stock";
import type { Limits } from "@/lib/limits";
import type { ToolContext } from "@/lib/mcp/types";
import { listAssets } from "@/lib/media/service";
import { createProject, getProject } from "@/lib/projects/service";
import { mediaContext } from "../media/context";
import { toolContext } from "./context";
import { NO_SOURCE } from "@/lib/stock/types";

const LICENSING =
  "Pixabay's and Pexels' files need no credit. From Openverse only CC0, CC BY and public domain are shown; a CC BY file must be credited in the video's description, and its credit line is given.";

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../fixtures/stock/${name}`, import.meta.url)));
const CLIP = fixture("clip.mp4");
const STILL = fixture("still.jpg");
const TONE = fixture("tone.mp3");

const SOUND_ID = "eab8a6e2-0ac8-4615-9e0d-ebde30523783";
const VIDEO_FILE = "https://videos.pexels.com/video-files/6754822/6754822-hd_1920_1080_25fps.mp4";
const pexelsVideo = {
  id: 6754822,
  url: "https://www.pexels.com/video/close-up-of-a-board-6754822/",
  image: "https://images.pexels.com/videos/6754822/pictures/preview-0.jpeg",
  duration: 15,
  user: { name: "Kampus", url: "https://www.pexels.com/@kampus" },
  video_files: [
    { file_type: "video/mp4", width: 3840, height: 2160, link: "https://videos.pexels.com/video-files/6754822/6754822-uhd.mp4" },
    { file_type: "video/mp4", width: 1920, height: 1080, link: VIDEO_FILE },
  ],
};
const PIXABAY_FILE = "https://cdn.pixabay.com/video/2015/08/08/125-135736646_medium.mp4";
const pixabayVideo = {
  id: 125,
  pageURL: "https://pixabay.com/videos/id-125/",
  tags: "circuit, board, macro",
  duration: 12,
  videos: { medium: { url: PIXABAY_FILE, width: 1920, height: 1080, thumbnail: "https://cdn.pixabay.com/video/2015/08/08/125-135736646_medium.jpg" } },
  user: "Coverr",
  user_id: 1281706,
};
const PHOTO_ID = "e6f1e363-050d-4fcd-99c8-f9e13bd7b8f0";
const openversePhoto = {
  id: PHOTO_ID, title: "circuit board", creator: "seriousbri", url: "https://live.staticflickr.com/2448/3736154699_69369c72c3_b.jpg",
  thumbnail: `https://api.openverse.org/v1/images/${PHOTO_ID}/thumb/`, foreign_landing_url: "https://www.flickr.com/photos/39535794@N05/3736154699", license: "cc0", width: 1024, height: 768,
};
let soundTitle = "Deep Whoosh #1";
const sound = (license = "by") => ({
  id: SOUND_ID, title: soundTitle, foreign_landing_url: "https://freesound.org/people/Kinoton/sounds/351256",
  url: "https://cdn.freesound.org/previews/351/351256_2247456-hq.mp3", creator: "Kinoton", license, license_version: "4.0", duration: 2000, mature: false,
});

// The stock sources as this server reaches them, answering from fixtures, and Google through the pretend Drive. Every
// request is written down, so a test can say what went out.
function sources(google: typeof fetch) {
  const asked: { url: string; key: string | null }[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname.endsWith("googleapis.com")) return google(input, init);
    asked.push({ url: url.href, key: new Headers(init?.headers).get("authorization") });
    if (url.href === "https://api.pexels.com/videos/search?per_page=24&page=1&query=board") return Response.json({ videos: [pexelsVideo], next_page: "x" });
    if (url.href === "https://api.pexels.com/videos/videos/6754822") return Response.json(pexelsVideo);
    if (url.href === "https://api.pexels.com/videos/videos/404") return new Response("{}", { status: 404 });
    if (url.hostname === "pixabay.com" && url.pathname === "/api/videos/") return Response.json(url.searchParams.get("id") === "125" || url.searchParams.get("q") === "board" ? { totalHits: 1, hits: [pixabayVideo] } : { totalHits: 0, hits: [] });
    if (url.href === PIXABAY_FILE) return new Response(CLIP, { headers: { "content-length": String(CLIP.length) } });
    if (url.hostname === "cdn.pixabay.com") return new Response(STILL);
    if (url.hostname === "api.openverse.org" && url.pathname === "/v1/images/") return Response.json({ page_count: 1, results: [openversePhoto] });
    if (url.href === `https://api.openverse.org/v1/images/${PHOTO_ID}/thumb/`) return new Response(STILL);
    if (url.hostname === "api.openverse.org" && url.pathname === "/v1/audio/") return Response.json({ page_count: 1, results: [sound(), sound("by-sa")] });
    if (url.href === `https://api.openverse.org/v1/audio/${SOUND_ID}/`) return Response.json(sound());
    if (url.href === VIDEO_FILE) return new Response(CLIP, { headers: { "content-length": String(CLIP.length) } });
    if (url.hostname === "images.pexels.com") return new Response(STILL);
    if (url.hostname === "cdn.freesound.org") return new Response(TONE);
    throw new Error(`No fixture for ${url.href}`);
  }) as typeof fetch;
  return { fetchFn, asked };
}

async function setup(over: { stock?: boolean; storage?: boolean; key?: string | null; pixabay?: string | null; limits?: Partial<Limits> } = {}) {
  const mc = await mediaContext();
  const base = await toolContext(mc.db, { limits: over.limits });
  const { fetchFn, asked } = sources(mc.fake.fetch);
  const ctx: ToolContext = {
    ...base,
    fetch: fetchFn,
    stock: over.stock === false ? undefined : { keys: { pexels: over.key === undefined ? "pexels-key" : over.key, pixabay: over.pixabay ?? null }, storage: async () => (over.storage === false ? null : mc.deps.drive), origin: "https://app.test" },
  };
  const { id } = await createProject(mc.db, base.actor, { name: "Recap", format: "short_9x16" });
  const clips = async () => (await getProject(mc.db, base.actor, id))!.doc.tracks.flatMap((t) => t.clips.map((c) => ({ track: t.id, ...c })));
  return { mc, ctx, actor: base.actor, id, clips, asked };
}

describe("search_stock", () => {
  it("lists Pexels videos with their ids and a picture of each, and sends Pexels only the words, with the server's key", async () => {
    const { ctx, asked } = await setup();
    const result = await searchStockTool(ctx, { kind: "video", query: "board" });
    expect(result.isError).toBe(false);
    expect(result.text.split("\n")).toEqual([
      `Stock videos for "board" from Pexels, page 1. ${LICENSING}`,
      '1. pexels:video:6754822  "close up of a board" by "Kampus", 15 s, 1920×1080, Pexels',
      "More: page 2.",
      "Pictures of results 1 follow, in that order.",
      "To use one, pass its id as stock_id in an add_media item, in place of asset_id. It is added to the project's space's media, then placed.",
    ]);
    expect(result.images).toEqual([{ data: Buffer.from(STILL).toString("base64"), mimeType: "image/jpeg" }]);
    expect(asked[0]).toEqual({ url: "https://api.pexels.com/videos/search?per_page=24&page=1&query=board", key: "pexels-key" });
    expect(asked[1].url).toBe("https://images.pexels.com/videos/6754822/pictures/preview-0.jpeg?auto=compress&cs=tinysrgb&w=320");
  });

  it("finds sound effects with no key, CC BY with its credit line and share-alike left out", async () => {
    const { ctx, asked } = await setup({ key: null });
    const result = await searchStockTool(ctx, { kind: "sound", query: "whoosh" });
    expect(result.text).toContain(`1. openverse:audio:${SOUND_ID}  "Deep Whoosh #1" by "Kinoton", 2 s, Openverse, CC BY 4.0\n   Credit: "Deep Whoosh #1" by Kinoton (https://freesound.org/people/Kinoton/sounds/351256), licensed under CC BY 4.0`);
    expect(result.text).not.toContain("2. ");
    expect(result.images).toBeUndefined();
    expect(asked[0].key).toBeNull();
  });

  it("mixes every source the server has, or searches the one named", async () => {
    const { ctx, asked } = await setup({ key: null, pixabay: "pixabay-key" });
    const both = await searchStockTool(ctx, { kind: "video", query: "board" });
    expect(both.text.split("\n").slice(0, 2)).toEqual([`Stock videos for "board" from Pixabay, page 1. ${LICENSING}`, '1. pixabay:video:125  "circuit, board, macro" by "Coverr", 12 s, 1920×1080, Pixabay']);
    // The key goes in Pixabay's address, as it asks, and only there.
    expect(new URL(asked[0].url).searchParams.get("key")).toBe("pixabay-key");
    const photos = await searchStockTool(ctx, { kind: "image", source: "openverse" });
    expect(photos.text.split("\n").slice(0, 2)).toEqual([`Stock photos (popular now) from Openverse, page 1. ${LICENSING}`, `1. openverse:image:${PHOTO_ID}  "circuit board" by "seriousbri", 1024×768, Openverse, CC0`]);
    expect(photos.images).toHaveLength(1);
  });

  it("says so when the server has no source for the kind, or no stock at all", async () => {
    expect(await searchStockTool((await setup({ key: null })).ctx, { kind: "video" })).toEqual({ isError: true, text: NO_SOURCE.video });
    expect(await searchStockTool((await setup({ key: null })).ctx, { kind: "video", source: "pexels" })).toEqual({ isError: true, text: "Pexels has no videos on this server." });
    expect(await searchStockTool((await setup({ stock: false })).ctx, { kind: "music" })).toEqual({ isError: true, text: "There is no stock library on this server." });
  });
});

describe("add_media with a stock_id", () => {
  it("adds a Pexels video to the space's media through its Drive, then places it, and a repeat uses the same asset", async () => {
    const { mc, ctx, id, clips, asked } = await setup();
    const result = await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ stock_id: "video:6754822", duration_seconds: 0.5 }] });
    expect(result.isError).toBe(false);
    const [row] = await mc.db.select().from(assets).where(eq(assets.fileName, "close-up-of-a-board-pexels-6754822.mp4"));
    expect(row).toMatchObject({ kind: "video", status: "ready", name: "close up of a board · Kampus · Pexels", width: 64, height: 36, videoCodec: "avc", previewStatus: "failed", sizeBytes: CLIP.length, uploadedBy: "claude:u1" });
    expect(row.posterFileId).not.toBeNull();
    expect(mc.fake.files.get(row.driveFileId!)?.sizeBytes).toBe(CLIP.length);
    expect(result.text.split("\n").slice(0, 2)).toEqual(["Added 1 clip as version 1.", `items[0]: stock pexels:video:6754822 ("close up of a board", Pexels) is now in this space's media as asset ${row.id}.`]);
    expect((await clips()).map((c) => [c.track, c.type, "assetId" in c && c.assetId, c.duration])).toEqual([["v1", "video", row.id, 15]]);
    // The file's address came from Pexels' own answer, not from the agent.
    expect(asked.map((a) => a.url)).toContain(VIDEO_FILE);

    const again = await addMediaTool(ctx, { project_id: id, expected_version: 1, items: [{ stock_id: "video:6754822", duration_seconds: 0.5 }] });
    expect(again.text.split("\n")[1]).toBe(`items[0]: stock pexels:video:6754822 ("close up of a board", Pexels) was already in this space's media as asset ${row.id}.`);
    expect(await mc.db.$count(assets)).toBe(1);
    expect(asked.filter((a) => a.url === VIDEO_FILE)).toHaveLength(1);
  });

  it("adds a Pixabay video by its new id, fetched from Pixabay's own answer", async () => {
    const { mc, ctx, id, asked } = await setup({ key: null, pixabay: "pixabay-key" });
    const result = await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ stock_id: "pixabay:video:125", duration_seconds: 0.5 }] });
    expect(result.isError).toBe(false);
    const [row] = await mc.db.select().from(assets);
    expect(row).toMatchObject({ kind: "video", fileName: "circuit-board-macro-pixabay-125.mp4", name: "circuit, board, macro · Coverr · Pixabay", previewStatus: "failed" });
    expect(row.posterFileId).not.toBeNull();
    expect(asked.map((a) => a.url)).toContain(PIXABAY_FILE);
  });

  it("adds a CC BY sound to an audio track and says the credit to give", async () => {
    const { mc, ctx, id, clips } = await setup({ key: null });
    const result = await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ stock_id: `audio:${SOUND_ID}` }] });
    const [row] = await mc.db.select().from(assets);
    expect(row).toMatchObject({ kind: "audio", name: "Deep Whoosh #1 · Kinoton · CC BY 4.0", previewStatus: "none", posterFileId: null });
    expect(result.text).toContain(`is now in this space's media as asset ${row.id}. Put this credit in the video's description: "Deep Whoosh #1" by Kinoton`);
    expect((await clips()).map((c) => [c.track, c.type])).toEqual([["a1", "audio"]]);
  });

  it("refuses without storage, past the day's allowance, with both ids or neither, and for an id that isn't one, and places nothing", async () => {
    const noStorage = await setup({ storage: false });
    expect((await addMediaTool(noStorage.ctx, { project_id: noStorage.id, expected_version: 0, items: [{ stock_id: `audio:${SOUND_ID}` }] })).text).toMatch(/^This space has no storage connected/);

    const day = await setup({ limits: { connectorStockPerDay: 1 } });
    await addMediaTool(day.ctx, { project_id: day.id, expected_version: 0, items: [{ stock_id: `audio:${SOUND_ID}` }] });
    expect((await addMediaTool(day.ctx, { project_id: day.id, expected_version: 1, items: [{ stock_id: "video:6754822" }] })).text).toMatch(/^Your AI agents have added 1 stock files today/);

    const { ctx, id, clips } = await setup();
    expect((await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ asset_id: "a", stock_id: "video:1" }] })).text).toBe("items[0]: give asset_id or stock_id, one of the two.");
    expect((await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{}] })).text).toBe("items[0]: give asset_id or stock_id, one of the two.");
    expect((await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ stock_id: "https://evil.example/a.mp4" }] })).text).toMatch(/^items\[0\]: "https:\/\/evil.example\/a.mp4" is not a stock id/);
    expect((await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ stock_id: "video:404" }] })).text).toBe("items[0]: Stock item video:404 is no longer there. Search again.\nNothing was applied.");
    expect((await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ stock_id: "pixabay:video:125" }] })).text).toBe("items[0]: Pixabay isn't set up on this server, so its stock can't be added. Search again.\nNothing was applied.");
    expect(await clips()).toEqual([]);
  });

  it("names the agent and the member in the library, and cuts a long title so the credit still fits", async () => {
    soundTitle = `A very long field recording ${"of the crowd ".repeat(12)}at the finals`;
    try {
      const { mc, ctx, actor, id } = await setup({ key: null });
      expect((await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ stock_id: `audio:${SOUND_ID}` }] })).isError).toBe(false);
      const [view] = await listAssets(mc.db, actor);
      expect(view.uploadedByName).toBe("Claude (for Ada Lovelace)");
      expect(Array.from(view.name).length).toBeLessThanOrEqual(120);
      expect(view.name).toMatch(/^A very long field recording .* · Kinoton · CC BY 4\.0$/);
    } finally {
      soundTitle = "Deep Whoosh #1";
    }
  });

  it("checks the library's items before fetching any stock file", async () => {
    const { ctx, id, asked } = await setup();
    const result = await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ stock_id: "video:6754822" }, { asset_id: "made-up-id" }] });
    expect(result.text).toBe('items[1]: No asset with id "made-up-id". Call list_assets to see the ids.\nNothing was applied.');
    expect(asked).toEqual([]);
  });

  it("is refused for a viewer before anything is fetched", async () => {
    const { mc, ctx, id, asked } = await setup();
    const viewer = { ...(await toolContext(mc.db, { id: "u9", role: "viewer" })), stock: ctx.stock, fetch: ctx.fetch };
    expect((await addMediaTool(viewer, { project_id: id, expected_version: 0, items: [{ stock_id: "video:6754822" }] })).text).toMatch(/^Your role is viewer\./);
    expect(asked).toEqual([]);
  });
});
