import { describe, expect, it } from "vitest";
import { scanJobs, type ScanWork } from "@/lib/editor/scan-jobs";
import { scanShare, scanStatus, type ScanStep } from "@/lib/editor/scan-step";
import { makeStore } from "./fixtures";

// A job the test ends by hand, with what it was given to say how far it is and to hear a stop.
function handJob() {
  let end!: () => void;
  let given!: Parameters<ScanWork>[0];
  const work: ScanWork = (job) => {
    given = job;
    return new Promise<void>((resolve) => (end = resolve));
  };
  return { work, end: () => end(), say: (step: ScanStep) => given.onStep(step), signal: () => given.signal };
}

describe("how far a look at a video has come", () => {
  it("is the share of the stretch behind a moment of it, held between none and all", () => {
    expect(scanShare(2, 1, 5)).toBe(0.25);
    expect([scanShare(0, 1, 5), scanShare(9, 1, 5), scanShare(3, 3, 3)]).toEqual([0, 1, 1]);
  });
  it("is said in the job's own words, in whole percent", () => {
    expect(scanStatus({ stage: "reading" }, "Following")).toBe("Reading the video…");
    expect(scanStatus({ stage: "looking", share: 0.419 }, "Following")).toBe("Following: 41%");
    expect(scanStatus({ stage: "looking", share: 1 }, "Looking at the motion")).toBe("Looking at the motion: 100%");
  });
});

describe("the looks running for a project's clips", () => {
  it("are one board for a project, and none of another's", () => {
    const store = makeStore();
    expect(scanJobs(store)).toBe(scanJobs(store));
    expect(scanJobs(makeStore())).not.toBe(scanJobs(store));
  });
  it("one runs for a clip at a time, is found by its clip, and is gone when it ends", async () => {
    const jobs = scanJobs(makeStore());
    const first = handJob();
    const done = jobs.run("x1", "follow", first.work);
    expect(jobs.of("x1")).toEqual({ kind: "follow", step: { stage: "reading" } });
    expect(jobs.of("c1")).toBeNull();
    // A second one for the same clip does not start; one for another clip does.
    let started = false;
    await jobs.run("x1", "stick", async () => void (started = true));
    expect(started).toBe(false);
    const other = handJob();
    const otherDone = jobs.run("c1", "stabilize", other.work);
    expect(jobs.of("c1")?.kind).toBe("stabilize");
    first.end();
    await done;
    expect(jobs.of("x1")).toBeNull();
    expect(jobs.of("c1")?.kind).toBe("stabilize");
    other.end();
    await otherDone;
  });
  it("tells whoever watches when the percent to show changes, and hands back the same job until it does", async () => {
    const jobs = scanJobs(makeStore());
    let told = 0;
    const stop = jobs.subscribe(() => told++);
    const hand = handJob();
    const done = jobs.run("x1", "follow", hand.work);
    expect(told).toBe(1);
    const before = jobs.of("x1");
    expect(jobs.of("x1")).toBe(before);
    hand.say({ stage: "looking", share: 0.101 });
    expect(told).toBe(2);
    hand.say({ stage: "looking", share: 0.104 }); // still 10%
    hand.say({ stage: "looking", share: 0.109 });
    expect(told).toBe(2);
    hand.say({ stage: "looking", share: 0.11 });
    expect([told, jobs.of("x1")?.step]).toEqual([3, { stage: "looking", share: 0.11 }]);
    hand.end();
    await done;
    expect(told).toBe(4);
    stop();
    await jobs.run("x1", "follow", async () => {});
    expect(told).toBe(4);
  });
  it("Cancel is heard by the job, which says no more; it is gone once its work has ended, also when that failed", async () => {
    const jobs = scanJobs(makeStore());
    const hand = handJob();
    const done = jobs.run("x1", "follow", hand.work);
    expect(hand.signal().aborted).toBe(false);
    jobs.cancel("x1");
    expect(hand.signal().aborted).toBe(true);
    hand.say({ stage: "looking", share: 0.5 });
    expect(jobs.of("x1")?.step).toEqual({ stage: "reading" });
    hand.end();
    await done;
    expect(jobs.of("x1")).toBeNull();
    jobs.cancel("x1"); // nothing to stop: nothing happens
    await expect(jobs.run("x1", "follow", async () => Promise.reject(new Error("broke")))).rejects.toThrow("broke");
    expect(jobs.of("x1")).toBeNull();
  });
});
