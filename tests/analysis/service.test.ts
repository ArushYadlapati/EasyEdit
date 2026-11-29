import { describe, expect, it } from "vitest";
import { analysisBriefs, loadAnalysis, measuredAssetIds, saveAnalysis } from "@/lib/analysis/service";
import { ANALYZER_VERSION } from "@/lib/analysis/types";
import { LIMITS } from "@/lib/limits";
import { removeAsset } from "@/lib/media/service";
import { personalSpaceId } from "@/lib/spaces/types";
import { AUDIO, IMAGE, mediaContext, readyAsset } from "../media/context";
import { SONG_ANALYSIS, TINY_JPEG, VIDEO_ANALYSIS } from "./fixtures";

describe("kept measurements of media", () => {
  it("keeps a video's measurements and sheet, and a song's beat, and reads them back", async () => {
    const ctx = await mediaContext();
    const video = await readyAsset(ctx);
    const song = await readyAsset(ctx, ctx.ada, AUDIO);
    expect(await measuredAssetIds(ctx.db, ctx.ada)).toEqual([]);
    await saveAnalysis(ctx.db, ctx.ada, video.id, { analysis: VIDEO_ANALYSIS, sheet: TINY_JPEG });
    await saveAnalysis(ctx.db, ctx.grace, song.id, { analysis: SONG_ANALYSIS, sheet: null });

    expect((await measuredAssetIds(ctx.db, ctx.vera)).sort()).toEqual([video.id, song.id].sort()); // a viewer may ask
    const kept = await loadAnalysis(ctx.db, ctx.ada.spaceId, video.id, { sheet: true });
    expect(kept?.analysis).toEqual(VIDEO_ANALYSIS);
    expect(kept?.sheet).toEqual(TINY_JPEG);
    expect((await loadAnalysis(ctx.db, ctx.ada.spaceId, video.id, { sheet: false }))?.sheet).toBeNull();
    expect((await loadAnalysis(ctx.db, ctx.ada.spaceId, song.id, { sheet: false }))?.analysis?.music?.bpm).toBe(120);

    const briefs = await analysisBriefs(ctx.db, ctx.ada.spaceId, [video.id, song.id, "nobody"]);
    expect(briefs.get(video.id)).toEqual({ failed: false, shots: 4, bpm: null, frames: true });
    expect(briefs.get(song.id)).toEqual({ failed: false, shots: null, bpm: 120, frames: false });
    expect(briefs.has("nobody")).toBe(false);
  });

  it("keeps why a file couldn't be measured, and a later measuring replaces it", async () => {
    const ctx = await mediaContext();
    const video = await readyAsset(ctx);
    await saveAnalysis(ctx.db, ctx.ada, video.id, { failed: "  No frame could be read.  " });
    expect(await loadAnalysis(ctx.db, ctx.ada.spaceId, video.id, { sheet: false })).toMatchObject({ analysis: null, failure: "No frame could be read." });
    expect(await measuredAssetIds(ctx.db, ctx.ada)).toEqual([video.id]);
    expect((await analysisBriefs(ctx.db, ctx.ada.spaceId, [video.id])).get(video.id)?.failed).toBe(true);
    await saveAnalysis(ctx.db, ctx.ada, video.id, { analysis: VIDEO_ANALYSIS, sheet: null });
    expect(await loadAnalysis(ctx.db, ctx.ada.spaceId, video.id, { sheet: true })).toMatchObject({ failure: null, sheet: null });
  });

  it("drops a sheet plan when no sheet came with it", async () => {
    const ctx = await mediaContext();
    const video = await readyAsset(ctx);
    await saveAnalysis(ctx.db, ctx.ada, video.id, { analysis: VIDEO_ANALYSIS, sheet: null });
    expect((await loadAnalysis(ctx.db, ctx.ada.spaceId, video.id, { sheet: false }))?.analysis?.picture?.sheet).toBeNull();
  });

  it("lets only editors save, and answers 404 outside the space", async () => {
    const ctx = await mediaContext();
    const video = await readyAsset(ctx);
    await expect(saveAnalysis(ctx.db, ctx.vera, video.id, { analysis: VIDEO_ANALYSIS, sheet: null })).rejects.toMatchObject({ status: 403 });
    const stranger = { ...ctx.grace, spaceId: personalSpaceId(ctx.grace.userId) };
    await expect(saveAnalysis(ctx.db, stranger, video.id, { analysis: VIDEO_ANALYSIS, sheet: null })).rejects.toMatchObject({ status: 404 });
    expect(await loadAnalysis(ctx.db, stranger.spaceId, video.id, { sheet: false })).toBeNull();
  });

  it("refuses measurements that don't fit the file", async () => {
    const ctx = await mediaContext();
    const video = await readyAsset(ctx);
    const song = await readyAsset(ctx, ctx.ada, AUDIO);
    const image = await readyAsset(ctx, ctx.ada, IMAGE);
    const refused = (assetId: string, analysis: unknown, sheet: Uint8Array<ArrayBuffer> | null = null) =>
      expect(saveAnalysis(ctx.db, ctx.ada, assetId, { analysis, sheet })).rejects.toMatchObject({ status: 400 });
    await refused(image.id, VIDEO_ANALYSIS);
    await refused(song.id, VIDEO_ANALYSIS); // a video's measurements on a song
    await refused(video.id, SONG_ANALYSIS);
    await refused(video.id, { ...VIDEO_ANALYSIS, seconds: 60 }); // past the end of a 12.5 s file
    await refused(video.id, { ...VIDEO_ANALYSIS, version: ANALYZER_VERSION + 1 });
    await refused(video.id, { ...VIDEO_ANALYSIS, extra: 1 });
    await refused(video.id, VIDEO_ANALYSIS, new Uint8Array([1, 2, 3, 4])); // not a JPEG
    await refused(video.id, VIDEO_ANALYSIS, new Uint8Array(LIMITS.styleSheetBytes + 1).fill(0xff));
    await refused(song.id, SONG_ANALYSIS, TINY_JPEG); // no plan for a sheet
    expect(await measuredAssetIds(ctx.db, ctx.ada)).toEqual([]);
  });

  it("goes when the file is removed from the library", async () => {
    const ctx = await mediaContext();
    const video = await readyAsset(ctx);
    await saveAnalysis(ctx.db, ctx.ada, video.id, { analysis: VIDEO_ANALYSIS, sheet: TINY_JPEG });
    await removeAsset(ctx.deps, ctx.ada, video.id);
    expect(await loadAnalysis(ctx.db, ctx.ada.spaceId, video.id, { sheet: false })).toBeNull();
  });

  it("refuses to save for a file already removed (a save that loses the race to a removal is dropped after it lands)", async () => {
    const ctx = await mediaContext();
    const video = await readyAsset(ctx);
    const { assets } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    await ctx.db.update(assets).set({ removedAt: new Date(), removedBy: "u1" }).where(eq(assets.id, video.id));
    await expect(saveAnalysis(ctx.db, ctx.ada, video.id, { analysis: VIDEO_ANALYSIS, sheet: null })).rejects.toMatchObject({ status: 404 });
    expect(await loadAnalysis(ctx.db, ctx.ada.spaceId, video.id, { sheet: false })).toBeNull();
  });
});
