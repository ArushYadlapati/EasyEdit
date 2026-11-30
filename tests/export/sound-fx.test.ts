import { describe, expect, it } from "vitest";
import { LIMIT_CEILING, NO_FX, createLimiter } from "@/lib/audio/clean-dsp";
import { mediaWants } from "@/lib/editor/media-plan";
import { findClip } from "@/lib/editor/store";
import { mixParts } from "@/lib/export/mix";
import { audioBlocks } from "@/lib/export/schedule";
import { createSoundPool } from "@/lib/export/sound-pool";
import { soundSchedule } from "@/lib/export/sound-schedule";
import { fxOf } from "@/lib/render/clip-sound";
import { applyOps, prepareOps, type Clip, type MediaClip, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc, video } from "../editor/fixtures";
import { fakeSoundIO, file } from "./fakes";

// The sample project (v1: c1 0-30, c2 30-60) with a song m1 on a1.
function songDoc(extra: Record<string, unknown> = {}): TimelineDoc {
  const d = sampleDoc();
  d.tracks[3].clips = [video("m1", 0, 60, { type: "audio", assetId: "song", ...extra })];
  return d;
}
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
const m1 = (d: TimelineDoc) => findClip(d, "m1")!.clip as MediaClip;
const FILES = { song: file("song.mp3"), "prev-a": file("a.mp4") };

describe("a clip's sound clean-up in the ops", () => {
  it("is set a part at a time, keeps the rest, and an undo turns a first-time part off again", () => {
    const d = songDoc();
    const one = run(d, [{ op: "update_clip", clipId: "m1", patch: { sound: { bass: 4 } } }]);
    const two = run(one.doc, [{ op: "update_clip", clipId: "m1", patch: { sound: { lowCut: true, gate: 0.4 } } }]);
    expect(m1(two.doc).sound).toEqual({ bass: 4, lowCut: true, gate: 0.4 });
    expect(m1(applyOps(two.doc, roundTrip(two.inverse)).doc).sound).toEqual({ bass: 4, lowCut: false, gate: 0 });
    expect(fxOf(m1(applyOps(one.doc, roundTrip(one.inverse)).doc))).toBeNull();
  });

  it("stays in range, on clips that sound", () => {
    const d = songDoc();
    expect(() => run(d, [{ op: "update_clip", clipId: "m1", patch: { sound: { bass: 13 } } }])).toThrow(/bass/);
    expect(() => run(d, [{ op: "update_clip", clipId: "m1", patch: { sound: { gate: 2 } } }])).toThrow(/gate/);
    expect(() => run(d, [{ op: "update_clip", clipId: "m1", patch: { sound: { chorus: 1 } } }])).toThrow();
    expect(() => run(d, [{ op: "update_clip", clipId: "x1", patch: { sound: { bass: 1 } } }])).toThrow(/"sound" is not allowed on a text clip/);
    expect(() => run(d, [{ op: "update_clip", clipId: "c1", patch: { sound: { treble: -3 } } }])).not.toThrow();
  });

  it("an expect guards one part, and one never set counts as off", () => {
    const guarded: OpInput[] = [{ op: "update_clip", clipId: "m1", patch: { sound: { compress: 0.5 } }, expect: { sound: { compress: 0 } } }];
    const after = run(songDoc(), guarded).doc;
    expect(m1(after).sound?.compress).toBe(0.5);
    expect(() => run(after, guarded)).toThrow();
  });

  it("is nothing to process while every part is off", () => {
    expect(fxOf(m1(songDoc()))).toBeNull();
    expect(fxOf(m1(songDoc({ sound: {} })))).toBeNull();
    expect(fxOf(m1(songDoc({ sound: { bass: 0, gate: 0, lowCut: false } })))).toBeNull();
    expect(fxOf(m1(songDoc({ sound: { mid: 3 } })))).toEqual({ ...NO_FX, mid: 3 });
    expect(fxOf(songDoc().tracks[1].clips[0])).toBeNull(); // a text clip
  });
});

describe("a clip's echo, reverb and width in the ops", () => {
  it("are set a part at a time beside the clean-up, and an undo takes a first-time part back to off, through JSON", () => {
    const d = songDoc({ sound: { bass: 4 } });
    const set = run(d, [{ op: "update_clip", clipId: "m1", patch: { sound: { echo: 0.4, echoTime: 0.5, reverb: 0.3, reverbSize: 0.8, width: -1 } } }]);
    expect(m1(set.doc).sound).toEqual({ bass: 4, echo: 0.4, echoTime: 0.5, reverb: 0.3, reverbSize: 0.8, width: -1 });
    expect(set.inverse).toEqual([
      { op: "update_clip", clipId: "m1", patch: { sound: { echo: 0, echoTime: 0.3, reverb: 0, reverbSize: 0.5, width: 0 } }, expect: { sound: { echo: 0.4, echoTime: 0.5, reverb: 0.3, reverbSize: 0.8, width: -1 } } },
    ]);
    const undone = applyOps(set.doc, prepareOps(roundTrip(set.inverse)));
    expect(m1(undone.doc).sound).toEqual({ bass: 4, echo: 0, echoTime: 0.3, reverb: 0, reverbSize: 0.5, width: 0 });
    expect(fxOf(m1(undone.doc))).toEqual({ ...NO_FX, bass: 4 });
    // And the redo sets them again.
    expect(m1(applyOps(undone.doc, prepareOps(roundTrip(undone.inverse))).doc).sound).toEqual(m1(set.doc).sound);
  });

  it("stay in range: amounts 0 to 1, an echo's time a twentieth of a second to a second and a half, a width −1 to 1", () => {
    const d = songDoc();
    const set = (sound: Record<string, unknown>) => () => run(d, [{ op: "update_clip", clipId: "m1", patch: { sound } }]);
    for (const [ok, sound] of [
      [true, { echo: 0 }], [true, { echo: 1 }], [false, { echo: 1.01 }], [false, { echo: -0.1 }],
      [true, { echoTime: 0.05 }], [true, { echoTime: 1.5 }], [false, { echoTime: 0.04 }], [false, { echoTime: 1.6 }],
      [true, { reverb: 1 }], [false, { reverb: 1.5 }], [false, { reverb: -1 }],
      [true, { reverbSize: 0 }], [true, { reverbSize: 1 }], [false, { reverbSize: 1.1 }], [false, { reverbSize: -0.1 }],
      [true, { width: -1 }], [true, { width: 1 }], [false, { width: 1.2 }], [false, { width: -1.2 }],
      [false, { echo: "lots" }],
    ] as const) {
      if (ok) expect(set(sound), JSON.stringify(sound)).not.toThrow();
      else expect(set(sound), JSON.stringify(sound)).toThrow(new RegExp(Object.keys(sound)[0]));
    }
  });

  it("are for clips that sound: a video and an audio clip take them, a text clip and a picture do not", () => {
    const d = songDoc();
    expect(() => run(d, [{ op: "update_clip", clipId: "c1", patch: { sound: { reverb: 0.3 } } }])).not.toThrow();
    expect(() => run(d, [{ op: "update_clip", clipId: "x1", patch: { sound: { echo: 0.3 } } }])).toThrow(/"sound" is not allowed on a text clip/);
    d.tracks[0].clips = [video("p1", 0, 30, { type: "image" })];
    expect(() => run(d, [{ op: "update_clip", clipId: "p1", patch: { sound: { width: 1 } } }])).toThrow(/"sound" is not allowed on an image clip/);
  });

  it("an expect guards one part, and one never set counts as its neutral value", () => {
    const d = songDoc();
    const guarded = (expect: Record<string, unknown>): OpInput[] => [{ op: "update_clip", clipId: "m1", patch: { sound: { echo: 0.5 } }, expect: { sound: expect } }];
    expect(() => run(d, guarded({ echo: 0, echoTime: 0.3, reverb: 0, reverbSize: 0.5, width: 0 }))).not.toThrow();
    expect(() => run(d, guarded({ echoTime: 0.4 }))).toThrow(/changed since this edit/);
    const after = run(d, guarded({ echo: 0 })).doc;
    expect(() => run(after, guarded({ echo: 0 }))).toThrow(/changed since this edit/);
  });

  it("only an echo, a reverb or a width that is on makes a clip one to process: a time or a size alone does not", () => {
    expect(fxOf(m1(songDoc({ sound: { echoTime: 1, reverbSize: 1 } })))).toBeNull();
    expect(fxOf(m1(songDoc({ sound: { echo: 0, reverb: 0, width: 0 } })))).toBeNull();
    expect(fxOf(m1(songDoc({ sound: { echo: 0.2 } })))).toEqual({ ...NO_FX, echo: 0.2 });
    expect(fxOf(m1(songDoc({ sound: { reverb: 0.2, reverbSize: 1 } })))).toEqual({ ...NO_FX, reverb: 0.2, reverbSize: 1 });
    expect(fxOf(m1(songDoc({ sound: { width: -0.5 } })))).toEqual({ ...NO_FX, width: -0.5 });
  });

  it("are told to an agent reading the project in the words a patch takes, each only when it is not at its neutral value", async () => {
    const { describe: describeTimeline } = await import("@/lib/timeline/describe");
    const line = (sound: Record<string, unknown>) => describeTimeline(songDoc({ sound }), { detail: true }).split("\n").find((l) => l.includes("m1"))!;
    expect(line({ echo: 0.4, echoTime: 0.5, reverb: 0.3, reverbSize: 0.8, width: -1 })).toContain('sound={"echo":0.4,"echoTime":0.5,"reverb":0.3,"reverbSize":0.8,"width":-1}');
    // A time and a size at their usual values say nothing, as a part that is off says nothing.
    expect(line({ echo: 0.4, echoTime: 0.3, reverb: 0, reverbSize: 0.5, width: 0, lowCut: true })).toContain('sound={"echo":0.4,"lowCut":true}');
    expect(line({ echo: 0, echoTime: 0.3, reverb: 0, reverbSize: 0.5, width: 0 })).not.toContain("sound=");
    // What is printed is a patch: taken back in, it gives the same sound.
    const printed = JSON.parse(/sound=(\{[^}]*\})/.exec(line({ echo: 0.4, echoTime: 0.5, width: 0.5 }))![1]);
    expect(m1(run(songDoc(), [{ op: "update_clip", clipId: "m1", patch: { sound: printed } }]).doc).sound).toEqual({ echo: 0.4, echoTime: 0.5, width: 0.5 });
  });
});

describe("the clean-up on its way to the preview and the export", () => {
  it("reaches the preview's plan and the export's voice only where it is on", () => {
    const plain = songDoc();
    const cleaned = songDoc({ sound: { lowCut: true, mid: 3 } });
    const want = (d: TimelineDoc) => mediaWants(d, 10, { playing: true, rate: 1 }).find((w) => w.clipId === "m1")!;
    expect("fx" in want(plain)).toBe(false);
    expect(want(cleaned).fx).toEqual({ ...NO_FX, lowCut: true, mid: 3 });
    const voice = (d: TimelineDoc) => soundSchedule(d, { m1: "song" }, 30, 48_000).voices.find((v) => v.clipIds[0] === "m1")!;
    expect(voice(plain).fx).toBeUndefined();
    expect(voice(cleaned).fx).toEqual(want(cleaned).fx);
  });

  it("two clips that would run on as one voice stay two when their clean-up differs, and one when it is the same", () => {
    const d = sampleDoc();
    d.tracks[0].clips = [video("c1", 0, 30, { sound: { bass: 3 } }), video("c2", 30, 30, { in: 30, sound: { bass: 3 } })];
    expect(soundSchedule(d, { c1: "f", c2: "f" }, 30, 48_000).voices).toHaveLength(1);
    (d.tracks[0].clips[1] as MediaClip).sound = { bass: 4 };
    expect(soundSchedule(d, { c1: "f", c2: "f" }, 30, 48_000).voices).toHaveLength(2);
  });

  it("the export cleans a voice's sound before its volume, and carries on from block to block", async () => {
    const song = (extra: Record<string, unknown>) => [video("m1", 0, 60, { type: "audio", assetId: "song", ...extra }) as Clip];
    const mixOf = async (extra: Record<string, unknown>) => {
      const d = sampleDoc();
      d.tracks[0].clips = [];
      d.tracks[3].clips = song(extra);
      const pool = createSoundPool(soundSchedule(d, { m1: "song" }, 30, 48_000), FILES, fakeSoundIO()); // the fake file is 0.5 everywhere
      await pool.open();
      const out: number[] = [];
      for (const block of audioBlocks(60, 30, 48_000)) out.push(...(await pool.block(block)));
      return out;
    };
    const plain = await mixOf({});
    expect(plain[40_000]).toBe(0.5);
    // A steady 0.5 has nothing but rumble in it: the rumble filter takes it away.
    const cut = await mixOf({ sound: { lowCut: true } });
    expect(Math.abs(cut[100_000])).toBeLessThan(0.001);
    expect(Math.abs(cut[150_000])).toBeLessThan(0.001); // in the second block too: no jump at the join
    // The volume is set on what the clean-up leaves.
    const louder = await mixOf({ sound: { compress: 0.5 }, volume: 0.5 });
    const compressed = await mixOf({ sound: { compress: 0.5 } });
    expect(louder[100_000]).toBeCloseTo(compressed[100_000] / 2, 5);
  });
});

describe("the limiter on the export's mix", () => {
  const part = (level: number, count = 48_000) => ({ at: 0, left: new Float32Array(count).fill(level), right: new Float32Array(count).fill(level) });

  it("holds a mix that would pass the ceiling, where the clamp alone would chop it flat at 1", () => {
    const clamped = mixParts(48_000, [part(0.8), part(0.8)]);
    expect(clamped[1000]).toBe(1);
    const limited = mixParts(48_000, [part(0.8), part(0.8)], createLimiter(48_000));
    expect(limited[1000]).toBeCloseTo(LIMIT_CEILING, 5);
    expect(Math.max(...limited)).toBeLessThanOrEqual(LIMIT_CEILING + 1e-6);
  });

  it("leaves a mix under the ceiling exactly as the sum", () => {
    expect(mixParts(4, [part(0.25, 4), part(0.5, 4)], createLimiter(48_000))).toEqual(mixParts(4, [part(0.25, 4), part(0.5, 4)]));
  });

  it("is not thrown by a sample that is no number", () => {
    const bad = part(0.5, 4);
    bad.left[1] = NaN;
    const limiter = createLimiter(48_000);
    expect([...mixParts(4, [bad], limiter)]).toEqual([0.5, 0.5, 0, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect([...mixParts(2, [part(0.5, 2)], limiter)]).toEqual([0.5, 0.5, 0.5, 0.5]); // still working after it
  });

  it("is on in every export: a clip turned up to 400% is held, not clipped", async () => {
    const d = sampleDoc();
    d.tracks[0].clips = [];
    d.tracks[3].clips = [video("m1", 0, 30, { type: "audio", assetId: "song", volume: 4 }) as Clip];
    const pool = createSoundPool(soundSchedule(d, { m1: "song" }, 30, 48_000), FILES, fakeSoundIO()); // 0.5 × 4 = 2
    await pool.open();
    const [block] = audioBlocks(30, 30, 48_000);
    const mix = await pool.block(block);
    expect(mix[20_000]).toBeCloseTo(LIMIT_CEILING, 5);
  });
});

describe("the whole mix's volume in the export", () => {
  const exported = async (mix: { volume: number } | undefined, clipVolume = 1) => {
    const d = sampleDoc();
    d.tracks[0].clips = [];
    d.tracks[3].clips = [video("m1", 0, 30, { type: "audio", assetId: "song", volume: clipVolume }) as Clip];
    const pool = createSoundPool(soundSchedule({ ...d, ...(mix && { mix }) }, { m1: "song" }, 30, 48_000), FILES, fakeSoundIO()); // the fake file is 0.5 everywhere
    await pool.open();
    const [block] = audioBlocks(30, 30, 48_000);
    return pool.block(block);
  };

  it("turns everything down or up together, and a project that never set it is exactly as before", async () => {
    const plain = await exported(undefined);
    expect(plain[20_000]).toBe(0.5);
    expect(await exported({ volume: 1 })).toEqual(plain);
    expect((await exported({ volume: 0.5 }))[20_000]).toBe(0.25);
    expect((await exported({ volume: 1.5 }))[20_000]).toBe(0.75);
    expect(Math.max(...(await exported({ volume: 0 })))).toBe(0);
  });

  it("comes before the limiter: a mix turned up past full scale is held under the ceiling, and one turned down is not limited at all", async () => {
    expect((await exported({ volume: 4 }))[20_000]).toBeCloseTo(LIMIT_CEILING, 5);
    // A clip at 400% would be held; with the mix at a quarter it is back at 0.5, untouched.
    expect((await exported({ volume: 0.25 }, 4))[20_000]).toBeCloseTo(0.5, 6);
  });
});

describe("Clean up voice", () => {
  it("sets the voice settings on each selected clip that sounds, and skips locked tracks and clips already there", async () => {
    const { VOICE_CLEANUP, cleanUpOps } = await import("@/lib/editor/sound");
    const d = songDoc();
    const first = cleanUpOps(d, ["c1", "m1", "x1"]);
    expect(first.count).toBe(2);
    expect(first.ops[0]).toEqual({ op: "update_clip", clipId: "c1", patch: { sound: { ...VOICE_CLEANUP } } });
    const cleaned = run(d, first.ops).doc;
    expect(cleanUpOps(cleaned, ["c1", "m1"]).count).toBe(0);
    expect(cleanUpOps(cleaned, ["c1", "m1"], true).count).toBe(2);
    expect(cleanUpOps(d, ["c1", "m1"], true).count).toBe(0); // nothing on, nothing to take off
    d.tracks[3].locked = true;
    expect(cleanUpOps(d, ["c1", "m1"]).ops.map((op) => (op as { clipId: string }).clipId)).toEqual(["c1"]);
  });

  it("is told to an agent reading the project, only where some of it is on", async () => {
    const { describe: describeTimeline } = await import("@/lib/timeline/describe");
    expect(describeTimeline(songDoc())).not.toContain("sound=");
    expect(describeTimeline(songDoc({ sound: { lowCut: false, bass: 0 } }))).not.toContain("sound=");
    expect(describeTimeline(songDoc({ sound: { lowCut: true, gate: 0.25, bass: 0, mid: 3 } }))).toContain('sound={"lowCut":true,"gate":0.25,"mid":3}');
  });
});
