import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assets, projects } from "@/db/schema";
import { finishMove, openCopy, startMove, usedAssetIds } from "@/lib/projects/move";
import { MOVE_MESSAGES } from "@/lib/projects/move-messages";
import type { TimelineDoc } from "@/lib/timeline";
import { mediaClip } from "../media/context";
import { copyAll, moveWorld } from "./move-world";

afterEach(() => vi.restoreAllMocks());

// The move world's project with two built-in sounds on an audio track of their own, beside its video and image.
async function world() {
  const x = await moveWorld();
  const doc = structuredClone(x.doc) as TimelineDoc;
  doc.tracks.push({
    id: "t-audio", kind: "audio", name: "audio", muted: false, hidden: false, locked: false,
    clips: [
      { id: "s1", ...mediaClip("sfx:impact-deep", { type: "audio", start: 0, duration: 84 }) },
      { id: "s2", ...mediaClip("sfx:whoosh-short", { type: "audio", start: 100, duration: 15 }) },
    ],
  } as never);
  await x.w.db.update(projects).set({ doc }).where(eq(projects.id, "p1"));
  return { x, doc };
}

describe("moving a project that uses built-in sounds", () => {
  it("they are no part of the media a move has to copy", async () => {
    const { x, doc } = await world();
    expect(usedAssetIds(doc)).toEqual([x.a, x.b]);
  });

  it("the move starts with only the space's own files to copy, and will not copy a built-in sound if asked", async () => {
    const { x } = await world();
    const plan = await startMove(x.deps, x.actor, { projectId: "p1", toSpaceId: x.w.personal });
    expect(plan.items.map((item) => item.sourceAssetId)).toEqual([x.a, x.b]);
    await expect(openCopy(x.deps, "u1", plan.moveId, "sfx:impact-deep")).rejects.toMatchObject({ code: "INVALID", message: MOVE_MESSAGES.notInProject });
  });

  it("the move finishes with the sounds still named by their own ids, and makes no copy of them", async () => {
    const { x, doc } = await world();
    const plan = await startMove(x.deps, x.actor, { projectId: "p1", toSpaceId: x.w.personal });
    const copies = await copyAll(x, "u1", plan.moveId);
    expect([...copies.keys()]).toEqual([x.a, x.b]);
    const done = await finishMove(x.deps, "u1", plan.moveId);
    expect(done).toMatchObject({ projectId: "p1", spaceId: x.w.personal });
    const [after] = await x.w.db.select().from(projects).where(eq(projects.id, "p1"));
    const byId = new Map(after.doc.tracks.flatMap((t) => t.clips).map((c) => [c.id, c]));
    expect(byId.get("c1")).toMatchObject({ assetId: copies.get(x.a) });
    expect(byId.get("s1")).toEqual(doc.tracks[2].clips[0]);
    expect(byId.get("s2")).toEqual(doc.tracks[2].clips[1]);
    const rows = await x.w.db.select({ id: assets.id }).from(assets);
    expect(rows.some((row) => row.id.startsWith("sfx:"))).toBe(false);
    expect(rows).toHaveLength(4); // two sources and their two copies
  });
});
