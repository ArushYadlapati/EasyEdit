import { describe, expect, it } from "vitest";
import { ringSeconds, NO_FX } from "@/lib/audio/clean-dsp";
import { editTimelineTool } from "@/lib/mcp/tools/edit-timeline";
import { createProject, getProject } from "@/lib/projects/service";
import { soundSchedule } from "@/lib/export/sound-schedule";
import type { MediaClip } from "@/lib/timeline";
import { makeTestDb } from "../helpers/db";
import { toolContext } from "./context";
import { MIX_EXAMPLES } from "@/lib/mcp/guide-examples";

// The ops the notes for this work show, word for word, sent by an agent through the connector, as the editing guide
// shows them (MIX_EXAMPLES in guide-examples.ts, where each is explained). Frames at 30 a second.
const EXAMPLE_MIX_OPS = MIX_EXAMPLES;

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
