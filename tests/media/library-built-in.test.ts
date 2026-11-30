import { describe, expect, it } from "vitest";
import { builtInAssets, isBuiltInSound } from "@/lib/audio/sfx-catalogue";
import type { MediaApi } from "@/lib/media/api";
import { createLibraryStore, visibleAssets } from "@/lib/media/library-store";
import type { AssetView } from "@/lib/media/types";

const asset = (id: string, over: Partial<AssetView> = {}): AssetView => ({
  id, kind: "audio", name: "theme", fileName: "theme.mp3", sizeBytes: 2_000_000, status: "ready", removed: false,
  durationMs: 95_000, width: null, height: null, fps: null, hasAudio: true, originalFileId: `o-${id}`, previewStatus: "none",
  previewFileId: null, posterFileId: null, event: null, uploadedBy: "user-ada", uploadedByName: "Ada Lovelace", createdAt: "2026-11-10T18:40:00.000Z",
  ...over,
});

// A pretend server holding these assets, and every call made to it. builtIn: whether the store is given the kit.
function setup(held: AssetView[] = [], builtIn = true) {
  const calls: unknown[][] = [];
  const unused = async (): Promise<never> => {
    throw new Error("The library store does not make this call.");
  };
  const api: MediaApi = {
    async list(ids) {
      calls.push(ids ? ["list", ids] : ["list"]);
      return { ok: true, assets: ids ? held.filter((one) => ids.includes(one.id)) : held.filter((one) => !one.removed), setUp: true };
    },
    async update(assetId, patch) {
      calls.push(["update", assetId, patch]);
      return { ok: true, asset: { ...held.find((one) => one.id === assetId)!, ...patch } };
    },
    async remove(assetId) {
      calls.push(["remove", assetId]);
      return { ok: true };
    },
    open: unused, offset: unused, complete: unused, openFile: unused, completeFile: unused, previewFailed: unused, addLocal: unused, localFile: unused, readToken: unused,
  };
  const store = createLibraryStore({ api, ...(builtIn && { builtIn: { assets: builtInAssets(), has: isBuiltInSound } }) });
  return { store, state: () => store.getState(), calls };
}

describe("a library that has the built-in sounds", () => {
  it("finds one by its id from the start, before the library has loaded", () => {
    const { state, calls } = setup();
    expect(state().loaded).toBe(false);
    expect(state().assets["sfx:boom"]).toMatchObject({ id: "sfx:boom", kind: "audio", name: "Boom", status: "ready", removed: false, durationMs: 3000, originalFileId: "sfx:boom" });
    expect(state().assets["sfx:taken-out"]).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it("never lists one: what is counted and shown is the space's own media", async () => {
    const { state } = setup([asset("a1")]);
    expect(Object.values(state().assets)).toEqual([]);
    expect(visibleAssets(state())).toEqual([]);
    await state().refresh("open");
    expect(Object.keys(state().assets)).toEqual(["a1"]);
    expect(visibleAssets(state()).map((one) => one.id)).toEqual(["a1"]);
    expect(state().assets["sfx:boom"]?.name).toBe("Boom");
  });

  it("still finds one after the library is fetched, and after an asset is added, renamed or removed", async () => {
    const { state } = setup([asset("a1"), asset("a2")]);
    const found = () => state().assets["sfx:whoosh-short"]?.name;
    await state().refresh("open");
    expect(found()).toBe("Whoosh, short");
    state().put(asset("a3"));
    expect(found()).toBe("Whoosh, short");
    await state().rename("a1", "intro");
    expect(found()).toBe("Whoosh, short");
    await state().remove("a2");
    expect(found()).toBe("Whoosh, short");
    await state().ensure(["a9"]);
    expect(found()).toBe("Whoosh, short");
    expect(Object.keys(state().assets).sort()).toEqual(["a1", "a2", "a3"]);
  });

  it("never asks the server about a built-in id, whether or not the kit still has it", async () => {
    const { state, calls } = setup([asset("a9")]);
    expect(await state().ensure(["sfx:boom", "sfx:taken-out", "a9", "sfx:tick"])).toEqual([]);
    expect(calls).toEqual([["list", ["a9"]]]);
    expect(await state().ensure(["sfx:boom"])).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("will not rename, tag or remove one, and makes no call to try", async () => {
    const { state, calls } = setup();
    const refused = { ok: false, kind: "refused", message: "A built-in sound can't be renamed or removed." };
    expect(await state().rename("sfx:boom", "Kaboom")).toEqual(refused);
    expect(await state().setEvent("sfx:boom", "Regionals")).toEqual(refused);
    expect(await state().remove("sfx:boom")).toEqual(refused);
    expect(calls).toEqual([]);
    expect(state().assets["sfx:boom"]).toMatchObject({ name: "Boom", event: null, removed: false });
  });

  it("a library made without them has none", async () => {
    const { state, calls } = setup([], false);
    expect(state().assets["sfx:boom"]).toBeUndefined();
    await state().ensure(["sfx:boom"]);
    expect(calls).toEqual([["list", ["sfx:boom"]]]);
  });
});
