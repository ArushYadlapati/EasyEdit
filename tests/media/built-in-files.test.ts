import { describe, expect, it } from "vitest";
import { renderSound } from "@/lib/audio/sfx-synth";
import { withBuiltInSounds } from "@/lib/media/built-in-files";
import type { MediaFiles } from "@/lib/media/media-files";
import { as16Bit } from "../audio/spectrum";

// The files under the built-in sounds: they hold one Drive file, and note every call made to them.
function setup() {
  const calls: string[][] = [];
  const drive = new Blob(["footage"], { type: "video/mp4" });
  const under: MediaFiles = {
    async get(fileId) {
      calls.push(["get", fileId]);
      return fileId === "drive-1" ? { ok: true, blob: drive } : { ok: false, problem: "missing" };
    },
    async put(fileId) {
      calls.push(["put", fileId]);
    },
  };
  return { files: withBuiltInSounds(under), calls, drive };
}

describe("the editor's files with the built-in sounds among them", () => {
  it("answers a built-in sound's id with a WAV file made here, asking nothing of the files under it", async () => {
    const { files, calls } = setup();
    const got = await files.get("sfx:tick");
    if (!got.ok) throw new Error(got.problem);
    expect(got.blob.type).toBe("audio/wav");
    // A tenth of a second, two sides, two bytes a sample, after the 44 bytes that say so.
    expect(got.blob.size).toBe(44 + 4800 * 2 * 2);
    const bytes = new DataView(await got.blob.arrayBuffer());
    const text = (at: number) => String.fromCharCode(bytes.getUint8(at), bytes.getUint8(at + 1), bytes.getUint8(at + 2), bytes.getUint8(at + 3));
    expect([text(0), text(8), text(36)]).toEqual(["RIFF", "WAVE", "data"]);
    expect([bytes.getUint16(22, true), bytes.getUint32(24, true), bytes.getUint16(34, true)]).toEqual([2, 48_000, 16]);
    expect(calls).toEqual([]);
  });

  it("the file holds the sound's own samples, left and right in turn", async () => {
    const { files } = setup();
    const got = await files.get("sfx:swish");
    if (!got.ok) throw new Error(got.problem);
    const data = new Int16Array((await got.blob.arrayBuffer()).slice(44));
    const { sides } = renderSound("sfx:swish")!;
    const [left, right] = [as16Bit([sides[0]]), as16Bit([sides[1]])];
    expect(data.length).toBe(left.length * 2);
    expect([...data.filter((_, i) => i % 2 === 0)]).toEqual([...left]);
    expect([...data.filter((_, i) => i % 2 === 1)]).toEqual([...right]);
  });

  it("hands out the very same file each time, so the preview and the export read the same bytes", async () => {
    const { files } = setup();
    const first = await files.get("sfx:tick");
    const second = await files.get("sfx:tick");
    expect(first.ok && second.ok && first.blob === second.blob).toBe(true);
  });

  it("an id of the kit's form that the kit does not have is missing, and still asks nothing", async () => {
    const { files, calls } = setup();
    expect(await files.get("sfx:taken-out")).toEqual({ ok: false, problem: "missing" });
    expect(calls).toEqual([]);
  });

  it("reads every other file as before", async () => {
    const { files, calls, drive } = setup();
    expect(await files.get("drive-1")).toEqual({ ok: true, blob: drive });
    expect(await files.get("drive-2")).toEqual({ ok: false, problem: "missing" });
    expect(calls).toEqual([["get", "drive-1"], ["get", "drive-2"]]);
  });

  it("keeps nothing given to it under a built-in id, and passes every other file on", async () => {
    const { files, calls } = setup();
    await files.put("sfx:tick", new Blob(["x"]));
    await files.put("drive-3", new Blob(["x"]));
    expect(calls).toEqual([["put", "drive-3"]]);
    // What was put did not take the sound's place.
    const got = await files.get("sfx:tick");
    expect(got.ok && got.blob.size).toBe(44 + 4800 * 4);
  });
});
