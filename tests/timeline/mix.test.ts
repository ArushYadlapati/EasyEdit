import { describe as group, expect, it } from "vitest";
import { VOLUME_MAX, applyOps, describe, mixVolume, prepareOps, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { docWithCaptions } from "../helpers/docs";

const start = (): TimelineDoc => docWithCaptions("short_9x16");
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const setMix = (patch: Record<string, unknown>, expect?: Record<string, unknown>) => [{ op: "set_mix", patch, ...(expect && { expect }) }] as OpInput[];
// Inverse ops are stored and sent as JSON, so an undo must still work after the trip.
const roundTrip = (inverse: Op[]): Op[] => prepareOps(JSON.parse(JSON.stringify(inverse)));
// The project text's line about the mix, when it has one.
const mixLine = (d: TimelineDoc, detail = true) => describe(d, { detail }).split("\n").find((line) => line.startsWith("Mix:"));

group("the whole mix's volume", () => {
  it("is 1 in a project that never set it, and the project has no field for it", () => {
    expect(start().mix).toBeUndefined();
    expect(mixVolume(start())).toBe(1);
  });

  it("is set with set_mix, from silent to four times as mixed", () => {
    expect(run(start(), setMix({ volume: 0.5 })).doc.mix).toEqual({ volume: 0.5 });
    expect(mixVolume(run(start(), setMix({ volume: VOLUME_MAX })).doc)).toBe(4);
    expect(mixVolume(run(start(), setMix({ volume: 0 })).doc)).toBe(0);
  });

  it("refuses a volume out of range, a value that is no number and a setting it does not know", () => {
    expect(() => run(start(), setMix({ volume: 4.01 }))).toThrow(/set_mix \(op 0\) is invalid: patch\.volume/);
    expect(() => run(start(), setMix({ volume: -0.1 }))).toThrow(/patch\.volume/);
    expect(() => run(start(), setMix({ volume: "loud" }))).toThrow(/patch\.volume/);
    expect(() => run(start(), setMix({ loudness: -14 }))).toThrow(/set_mix/);
    expect(() => run(start(), setMix({ volume: 1 }, { loudness: 1 }))).toThrow(/set_mix/);
  });

  it("an undo takes a first-time volume back to 1, through JSON, and the redo sets it again", () => {
    const set = run(start(), setMix({ volume: 0.5 }));
    expect(set.inverse).toEqual([{ op: "set_mix", patch: { volume: 1 }, expect: { volume: 0.5 } }]);
    const undone = applyOps(set.doc, roundTrip(set.inverse));
    expect(mixVolume(undone.doc)).toBe(1);
    expect(undone.inverse).toEqual([{ op: "set_mix", patch: { volume: 0.5 }, expect: { volume: 1 } }]);
    expect(applyOps(undone.doc, roundTrip(undone.inverse)).doc).toEqual(set.doc);
  });

  it("an undo of a second change goes back to the first", () => {
    const first = run(start(), setMix({ volume: 0.5 })).doc;
    const second = run(first, setMix({ volume: 2 }));
    expect(second.inverse).toEqual([{ op: "set_mix", patch: { volume: 0.5 }, expect: { volume: 2 } }]);
    expect(applyOps(second.doc, roundTrip(second.inverse)).doc).toEqual(first);
  });

  it("a change that changes nothing leaves nothing to undo", () => {
    const first = run(start(), setMix({ volume: 0.5 })).doc;
    expect(run(first, setMix({ volume: 0.5 })).inverse).toEqual([]);
    expect(run(first, setMix({})).inverse).toEqual([]);
    expect(run(start(), setMix({})).doc.mix).toBeUndefined();
  });

  it("an expect guards it, and a mix never set counts as 1", () => {
    expect(() => run(start(), setMix({ volume: 2 }, { volume: 1 }))).not.toThrow();
    expect(() => run(start(), setMix({ volume: 2 }, { volume: 0.5 }))).toThrow(/set_mix: the mix changed since this edit/);
    const set = run(start(), setMix({ volume: 2 })).doc;
    expect(() => run(set, setMix({ volume: 3 }, { volume: 2 }))).not.toThrow();
    expect(() => run(set, setMix({ volume: 3 }, { volume: 1 }))).toThrow(/changed since this edit/);
  });

  it("is told to an agent reading the project, in the words set_mix takes, only when it is not 1", () => {
    expect(mixLine(start())).toBeUndefined();
    const quiet = run(start(), setMix({ volume: 0.5 })).doc;
    expect(mixLine(quiet)).toBe('Mix: {"volume":0.5}');
    expect(mixLine(quiet, false)).toBe('Mix: {"volume":0.5}');
    // Back at 1 it is as mixed again: nothing worth a line.
    expect(mixLine(run(quiet, setMix({ volume: 1 })).doc)).toBeUndefined();
    // The line can be copied back as the patch.
    const patch = JSON.parse(mixLine(quiet)!.slice("Mix: ".length));
    expect(run(start(), setMix(patch)).doc.mix).toEqual(quiet.mix);
  });
});
