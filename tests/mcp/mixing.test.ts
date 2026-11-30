import { describe, expect, it } from "vitest";
import { NO_FX } from "@/lib/audio/clean-dsp";
import { ringSeconds } from "@/lib/audio/ring";
import { editTimelineTool } from "@/lib/mcp/tools/edit-timeline";
import { createProject, getProject } from "@/lib/projects/service";
import { soundSchedule } from "@/lib/export/sound-schedule";
import type { MediaClip } from "@/lib/timeline";
import { makeTestDb } from "../helpers/db";
import { CLIP_TRANSFORM as transform } from "../media/context";
import { toolContext } from "./context";

// The ops the notes for this work show, word for word, sent by an agent through the connector. Frames at 30 a second.
// - hit: an impact on a cut at frame 90 with an echo a quarter of a second apart, which rings on two seconds past it.
// - pass: a whoosh on a second audio track in a large room, then faded out over its last 6 frames, so its reverb is
//   taken down with it and nothing rings on after it.
// - bed: a drone under the scene, made wider.
// - the whole mix turned down to 80%, then up to 120% with a guard that it was still at 80%.
export const EXAMPLE_MIX_OPS = [
  { op: "add_clip", trackId: "a1", clip: { id: "hit", type: "audio", assetId: "sfx:impact-hard", start: 90, duration: 36, in: 0, speed: 1, volume: 1, transform } },
  { op: "update_clip", clipId: "hit", patch: { sound: { echo: 0.4, echoTime: 0.25 } } },
  { op: "add_track", track: { id: "a2", kind: "audio", name: "Audio 2" } },
  { op: "add_clip", trackId: "a2", clip: { id: "pass", type: "audio", assetId: "sfx:whoosh-short", start: 83, duration: 15, in: 0, speed: 1, volume: 0.8, transform } },
  { op: "update_clip", clipId: "pass", patch: { sound: { reverb: 0.5, reverbSize: 0.8 }, fadeOut: 6 } },
  { op: "add_clip", trackId: "a1", clip: { id: "bed", type: "audio", assetId: "sfx:drone-dark", start: 150, duration: 240, in: 0, speed: 1, volume: 0.5, sound: { width: 0.6 }, transform } },
  { op: "set_mix", patch: { volume: 0.8 } },
  { op: "set_mix", patch: { volume: 1.2 }, expect: { volume: 0.8 } },
];

async function setup() {
  const db = await makeTestDb();
  const ctx = await toolContext(db);
  const { id } = await createProject(db, ctx.actor, { name: "Trailer", format: "short_9x16" });
  return { db, ctx, id, doc: async () => (await getProject(db, ctx.actor, id))!.doc };
}

describe("mixing through the connector", () => {
  it("takes the notes' example ops as written, and the project text shows each in the words a patch takes", async () => {
    const { ctx, id, doc } = await setup();
    const result = await editTimelineTool(ctx, { project_id: id, expected_version: 0, ops: EXAMPLE_MIX_OPS });
    expect(result.isError, result.text).toBe(false);
    const saved = await doc();
    expect(saved.mix).toEqual({ volume: 1.2 });
    const clip = (clipId: string) => saved.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId) as MediaClip;
    expect(clip("hit").sound).toEqual({ echo: 0.4, echoTime: 0.25 });
    expect(clip("pass").sound).toEqual({ reverb: 0.5, reverbSize: 0.8 });
    expect(clip("bed").sound).toEqual({ width: 0.6 });
    expect(result.text).toContain('Mix: {"volume":1.2}');
    const line = (clipId: string) => result.text.split("\n").find((l) => l.startsWith(`  ${clipId}  audio`))!;
    expect(line("hit")).toContain('sound={"echo":0.4,"echoTime":0.25}');
    expect(line("pass")).toContain('sound={"reverb":0.5,"reverbSize":0.8}');
    expect(line("bed")).toContain('sound={"width":0.6}');
    // What the export makes of it: the impact rings two seconds on, the faded whoosh not at all, the mix at 120%.
    const schedule = soundSchedule(saved, { hit: "sfx:impact-hard", pass: "sfx:whoosh-short", bed: "sfx:drone-dark" }, 30, 48_000);
    const ring = (clipId: string) => schedule.voices.find((v) => v.clipIds[0] === clipId)!.ring ?? 0;
    expect(ring("hit")).toBe(ringSeconds({ ...NO_FX, echo: 0.4, echoTime: 0.25 }) * 48_000);
    expect(ring("hit")).toBe(96_000);
    expect([ring("pass"), ring("bed")]).toEqual([0, 0]);
    expect(schedule.volume).toBe(1.2);
  });

  it("refuses a mix setting it does not know and a stale guard, and applies nothing", async () => {
    const { ctx, id, doc } = await setup();
    const unknown = await editTimelineTool(ctx, { project_id: id, expected_version: 0, ops: [{ op: "set_mix", patch: { loudness: -14 } }] });
    expect(unknown.isError).toBe(true);
    expect(unknown.text).toContain("Nothing was applied.");
    const stale = await editTimelineTool(ctx, { project_id: id, expected_version: 0, ops: [{ op: "set_mix", patch: { volume: 2 }, expect: { volume: 0.5 } }] });
    expect(stale.isError).toBe(true);
    expect((await doc()).mix).toBeUndefined();
  });
});
