import { describe, expect, it } from "vitest";
import { BUILT_IN_SOUNDS } from "@/lib/audio/sfx-catalogue";
import { loadAssetFacts } from "@/lib/media/service";
import { addMediaTool } from "@/lib/mcp/tools/add-media";
import { editTimelineTool } from "@/lib/mcp/tools/edit-timeline";
import { createProject, getProject } from "@/lib/projects/service";
import { SEED_TEAM_ID } from "@/lib/spaces/types";
import type { MediaClip } from "@/lib/timeline";
import { makeTestDb } from "../helpers/db";
import { CLIP_TRANSFORM as transform, insertAsset } from "../media/context";
import { toolContext } from "./context";

// A project in a space whose library is empty: nothing a built-in sound needs is there.
async function setup() {
  const db = await makeTestDb();
  const ctx = await toolContext(db);
  const { id } = await createProject(db, ctx.actor, { name: "Trailer", format: "short_9x16" });
  const sounds = async () => (await getProject(db, ctx.actor, id))!.doc.tracks.flatMap((t) => (t.kind === "audio" ? t.clips : [])) as MediaClip[];
  return { db, ctx, id, sounds };
}

// The ops the notes for this work show, word for word. Frames are at 30 a second, and a sound starts
// floor(anchor × fps) frames before the cut it is for.
// - hit: an impact (anchor 0.016 s, under a frame) starts on its cut, frame 120.
// - pass: a whoosh (anchor 0.26 s, 7 frames) for a cut at frame 90 starts at 83.
// - build: a long riser (anchor 3.94 s, 118 frames) for a cut at frame 300 starts at 182 and is let go by 302.
// - short-build: the same riser's last two seconds for a cut at frame 480: its first 60 frames are left off (in 60),
//   so it starts at 480 - (118 - 60) = 422.
// - bed: a drone has no hit and starts on its cut; it is turned down and faded out like any music.
export const EXAMPLE_SOUND_OPS = [
  { op: "add_clip", trackId: "a1", clip: { id: "hit", type: "audio", assetId: "sfx:impact-deep", start: 120, duration: 84, in: 0, speed: 1, volume: 1, transform } },
  { op: "add_track", track: { id: "a2", kind: "audio", name: "Audio 2" } },
  { op: "add_clip", trackId: "a2", clip: { id: "pass", type: "audio", assetId: "sfx:whoosh-short", start: 83, duration: 15, in: 0, speed: 1, volume: 0.8, transform } },
  { op: "add_clip", trackId: "a2", clip: { id: "build", type: "audio", assetId: "sfx:riser-long", start: 182, duration: 120, in: 0, speed: 1, volume: 0.7, transform } },
  { op: "add_clip", trackId: "a2", clip: { id: "short-build", type: "audio", assetId: "sfx:riser-long", start: 422, duration: 60, in: 60, speed: 1, volume: 0.7, transform } },
  { op: "add_clip", trackId: "a1", clip: { id: "bed", type: "audio", assetId: "sfx:drone-dark", start: 300, duration: 240, in: 0, speed: 1, volume: 0.5, fadeOut: 30, transform } },
  { op: "update_clip", clipId: "hit", patch: { volume: 0.9, pan: -0.2, sound: { bass: 3 } } },
];

describe("built-in sounds on the server", () => {
  it("are facts in every space, with no row: audio, ready, of the sound's length", async () => {
    const db = await makeTestDb();
    const video = await insertAsset(db);
    const facts = await loadAssetFacts(db, SEED_TEAM_ID, ["sfx:boom", video, "sfx:taken-out", "nope"]);
    expect([...facts.keys()].sort()).toEqual(["sfx:boom", video].sort());
    expect(facts.get("sfx:boom")).toEqual({ id: "sfx:boom", kind: "audio", ready: true, removed: false, durationMs: 3000 });
    expect((await loadAssetFacts(db, "some-other-space", ["sfx:boom"])).get("sfx:boom")?.ready).toBe(true);
    for (const sound of BUILT_IN_SOUNDS) expect((await loadAssetFacts(db, SEED_TEAM_ID, [sound.id])).get(sound.id)?.durationMs, sound.id).toBe(sound.seconds * 1000);
  });

  it("cost no query when they are all that is asked about", async () => {
    const db = await makeTestDb();
    let touched = 0;
    const counting = new Proxy(db, {
      get(target, key) {
        touched += 1;
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    expect((await loadAssetFacts(counting, SEED_TEAM_ID, ["sfx:boom", "sfx:tick", "sfx:taken-out"])).size).toBe(2);
    expect(touched).toBe(0);
  });

  it("add_media takes one by its id and puts it on an audio track for its whole length", async () => {
    const { ctx, id, sounds } = await setup();
    const result = await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ asset_id: "sfx:impact-deep", start_seconds: 4 }] });
    expect(result.isError, result.text).toBe(false);
    expect(result.text.split("\n")[0]).toBe("Added 1 clip as version 1.");
    expect((await sounds()).map((c) => [c.type, c.assetId, c.start, c.duration, c.in])).toEqual([["audio", "sfx:impact-deep", 120, 84, 0]]);
    expect(result.text).toContain('asset="sfx:impact-deep"');
  });

  it("add_media measures a range against the sound's own length", async () => {
    const { ctx, id, sounds } = await setup();
    const outside = await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ asset_id: "sfx:whoosh-short", in_seconds: 0.5 }] });
    expect(outside.text).toBe("items[0]: in_seconds is past the end of the media, which is 0.50 s long.\nNothing was applied.");
    // The end of a riser, by starting half a second in.
    await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ asset_id: "sfx:riser-short", in_seconds: 0.5, start_seconds: 1 }] });
    expect((await sounds()).map((c) => [c.start, c.duration, c.in])).toEqual([[30, 30, 15]]);
  });

  it("an id of the kit's form that the kit does not have is refused like any asset that is not there", async () => {
    const { ctx, id, sounds } = await setup();
    const missing = await addMediaTool(ctx, { project_id: id, expected_version: 0, items: [{ asset_id: "sfx:taken-out" }] });
    expect(missing).toEqual({ isError: true, text: 'items[0]: No asset with id "sfx:taken-out". Call list_assets to see the ids.\nNothing was applied.' });
    const op = { op: "add_clip", trackId: "a1", clip: { type: "audio", assetId: "sfx:taken-out", start: 0, duration: 30, in: 0, speed: 1, volume: 1, transform } };
    expect((await editTimelineTool(ctx, { project_id: id, expected_version: 0, ops: [op] })).isError).toBe(true);
    expect(await sounds()).toEqual([]);
  });

  it("a plain add_clip takes one, and the project text shows it by its id", async () => {
    const { ctx, id, sounds } = await setup();
    const result = await editTimelineTool(ctx, { project_id: id, expected_version: 0, ops: EXAMPLE_SOUND_OPS });
    expect(result.isError, result.text).toBe(false);
    expect((await sounds()).map((c) => [c.id, c.assetId, c.start, c.duration, c.in])).toEqual([
      ["hit", "sfx:impact-deep", 120, 84, 0],
      ["bed", "sfx:drone-dark", 300, 240, 0],
      ["pass", "sfx:whoosh-short", 83, 15, 0],
      ["build", "sfx:riser-long", 182, 120, 0],
      ["short-build", "sfx:riser-long", 422, 60, 60],
    ]);
    const line = (clipId: string) => result.text.split("\n").find((l) => l.startsWith(`  ${clipId}  audio`))!;
    expect(line("hit")).toContain('asset="sfx:impact-deep"');
    expect(line("hit")).toContain("vol=0.9");
    expect(line("hit")).toContain('pan=-0.2 sound={"bass":3}');
    expect(line("bed")).toContain('asset="sfx:drone-dark"');
    expect(line("short-build")).toContain("in=2.00s");
    // Each start is the rule's: the cut, less the whole frames to the sound's anchor, plus what was left off its start.
    const lead = (id: string) => Math.floor(BUILT_IN_SOUNDS.find((s) => s.id === id)!.anchor * 30);
    expect([120 - lead("sfx:impact-deep"), 90 - lead("sfx:whoosh-short"), 300 - lead("sfx:riser-long"), 480 - lead("sfx:riser-long") + 60]).toEqual([120, 83, 182, 422]);
  });

  it("a clip may not run past the end of its sound, or play it as a picture", async () => {
    const { ctx, id, sounds } = await setup();
    const clip = { id: "pass", type: "audio", assetId: "sfx:whoosh-short", start: 0, duration: 16, in: 0, speed: 1, volume: 1, transform };
    const long = await editTimelineTool(ctx, { project_id: id, expected_version: 0, ops: [{ op: "add_clip", trackId: "a1", clip }] });
    expect(long.isError).toBe(true);
    expect(long.text).toContain("would run past the end of its media, which is 15 frames long");
    const picture = await editTimelineTool(ctx, { project_id: id, expected_version: 0, ops: [{ op: "add_clip", trackId: "v1", clip: { ...clip, type: "video", duration: 15 } }] });
    expect(picture.isError).toBe(true);
    expect(picture.text).toContain("is audio");
    expect(await sounds()).toEqual([]);
    // Slowed to half speed it uses half as much of the sound, so it may be twice as long.
    const slow = await editTimelineTool(ctx, { project_id: id, expected_version: 0, ops: [{ op: "add_clip", trackId: "a1", clip: { ...clip, duration: 30, speed: 0.5 } }] });
    expect(slow.isError, slow.text).toBe(false);
  });
});
