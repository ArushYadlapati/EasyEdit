import { describe, expect, it } from "vitest";
import { assetAnalysis } from "@/db/schema";
import type { MediaAnalysis } from "@/lib/analysis/types";
import { NOT_MEASURED, briefText, measuredText } from "@/lib/mcp/media-text";
import { fetchTool } from "@/lib/mcp/tools/fetch";
import { listAssetsTool } from "@/lib/mcp/tools/list-assets";
import { SEED_TEAM_ID } from "@/lib/spaces/types";
import { SONG_ANALYSIS, TINY_JPEG, VIDEO_ANALYSIS } from "../analysis/fixtures";
import { makeTestDb } from "../helpers/db";
import { insertAsset } from "../media/context";
import { toolContext } from "./context";

const NOW = new Date("2026-11-29T14:00:00Z");
const AUDIO_ROW = { kind: "audio", fileName: "theme.mp3", mimeType: "audio/mpeg", width: null, height: null, fps: null, videoCodec: null, hasAudio: true, durationMs: 95_000 } as const;

async function setup() {
  const db = await makeTestDb();
  const ctx = { ...(await toolContext(db)), now: () => NOW };
  const video = await insertAsset(db, { name: "intake" });
  const song = await insertAsset(db, { ...AUDIO_ROW, name: "theme" });
  const keep = (assetId: string, analysis: MediaAnalysis | null, sheet: Uint8Array<ArrayBuffer> | null = null, failure: string | null = null) =>
    db.insert(assetAnalysis).values({ assetId, spaceId: SEED_TEAM_ID, version: 1, analysis, sheet, failure, createdBy: "u1", updatedAt: new Date("2026-11-29T13:00:00Z") });
  return { db, ctx, video, song, keep };
}

const fetchedText = (result: { text: string }) => (JSON.parse(result.text) as { text: string }).text;

describe("what agents read about the inside of media", () => {
  it("fetch shows a video's shots, colour, sound and its sheet of frames as a picture", async () => {
    const { ctx, video, keep } = await setup();
    await keep(video, VIDEO_ANALYSIS, TINY_JPEG);
    const result = await fetchTool(ctx, { id: `asset:${video}` });
    expect(result.isError).toBe(false);
    expect(result.images).toEqual([{ data: Buffer.from(TINY_JPEG).toString("base64"), mimeType: "image/jpeg" }]);
    const text = fetchedText(result);
    expect(text).toContain("What's in it (measured 1 hour ago by the editor");
    expect(text).toContain("Picture: 4 shots, 19.2 a minute");
    expect(text).toContain("  1. 0.00–2.40s (2.40s)");
    expect(text).toContain("  4. 9.10–12.50s (3.40s)");
    expect(text).toContain("Colour on average: mid-bright, moderately saturated, warm");
    expect(text).toContain("A sheet of 4 frames follows as a picture, each labelled with its time: 1.20s, 4.00s, 7.35s, 10.80s.");
    expect(text).toContain("Quiet stretches of 0.4 s or more (pauses, dead air; cut inside them, keeping a little breath): 5.10–6.90s.");
    expect(text).toContain("Loudest moments: 9.25s (-9.8 dB).");
    expect(text).toContain("Loudness each second, in dB: -30 -20 -19");
    expect(text).toContain("No steady beat was found");
  });

  it("fetch shows a song's tempo, bars, parts with the peak, and hardest hits, and no picture", async () => {
    const { ctx, song, keep } = await setup();
    await keep(song, SONG_ANALYSIS);
    const result = await fetchTool(ctx, { id: `asset:${song}` });
    expect(result.images).toBeUndefined();
    const text = fetchedText(result);
    expect(text).toContain("Music: 120 BPM, a steady beat (0.64). A beat every 0.50s, a bar (4 beats) every 2.00s.");
    expect(text).toContain("Bars start at (seconds): 1.00 3.00 5.00");
    expect(text).toContain("  49.00–81.00s loud (energy 0.92, +0.37 from the part before) ← the peak");
    expect(text).toContain("Hardest hits (land a cut, a title or an impact here): 17.00s (0.9), 49.00s (1), 65.00s (0.8).");
    expect(text).toContain("in_seconds and duration_seconds to take one shot or one part of a song");
  });

  it("fetch says when a file isn't measured yet, or couldn't be", async () => {
    const { ctx, video, song, keep } = await setup();
    expect(fetchedText(await fetchTool(ctx, { id: `asset:${video}` }))).toContain(NOT_MEASURED);
    await keep(song, null, null, "The sound couldn't be read in this browser.");
    expect(fetchedText(await fetchTool(ctx, { id: `asset:${song}` }))).toContain("It couldn't be measured: The sound couldn't be read in this browser. Go by its name");
  });

  it("list_assets says how many shots, a song's tempo, or that it isn't measured", async () => {
    const { ctx, video, song, keep } = await setup();
    await keep(video, VIDEO_ANALYSIS, TINY_JPEG);
    const before = (await listAssetsTool(ctx, {})).text;
    expect(before).toMatch(new RegExp(`${song} .*not measured yet`));
    await keep(song, SONG_ANALYSIS);
    const text = (await listAssetsTool(ctx, {})).text;
    expect(text).toMatch(new RegExp(`${video} .*with sound {2}4 shots {2}`));
    expect(text).toMatch(new RegExp(`${song} .*120 BPM {2}`));
  });

  it("a long song's bars are cut short and its loudness given in steps", () => {
    const beats = Array.from({ length: 1200 }, (_, i) => Math.round(i * 0.5 * 100) / 100);
    const long: MediaAnalysis = {
      ...SONG_ANALYSIS,
      seconds: 600,
      sound: { ...SONG_ANALYSIS.sound!, perSecond: Array.from({ length: 600 }, () => -12) },
      music: { ...SONG_ANALYSIS.music!, beats, barStarts: beats.filter((_, i) => i % 4 === 0) },
    };
    const text = measuredText({ analysis: long, failure: null, sheet: null, measuredAt: NOW }, NOW, false);
    expect(text).toContain("…and 140 more, about every 2.00s");
    expect(text).not.toContain("kept up to"); // 1200 beats is under the cap
    expect(text).toContain("Loudness every 4 seconds (the loudest second of each), in dB:");
  });

  it("a video with more cuts than are kept lists cut times, not shots", () => {
    const cuts = Array.from({ length: 400 }, (_, i) => Math.round((i + 1) * 2.2 * 100) / 100);
    const busy: MediaAnalysis = { ...VIDEO_ANALYSIS, seconds: 900, picture: { ...VIDEO_ANALYSIS.picture!, seconds: 900, cuts, shots: { ...VIDEO_ANALYSIS.picture!.shots, count: 901 } } };
    const text = measuredText({ analysis: busy, failure: null, sheet: null, measuredAt: NOW }, NOW, false);
    expect(text).toContain("these are 400 of its 900 cuts, spread evenly through it");
    expect(text).not.toContain("  1. 0.00–");
  });

  it("a brief for a list line", () => {
    expect(briefText("image", undefined)).toBeNull();
    expect(briefText("video", undefined)).toBe("not measured yet");
    expect(briefText("video", { failed: true, shots: null, bpm: null, frames: false })).toBe("couldn't be measured");
    expect(briefText("video", { failed: false, shots: 1, bpm: null, frames: true })).toBe("1 shot");
    expect(briefText("video", { failed: false, shots: 7, bpm: 128.4, frames: true })).toBe("7 shots, 128 BPM");
    expect(briefText("audio", { failed: false, shots: null, bpm: null, frames: false })).toBe("measured");
  });
});
