import { describe, expect, it } from "vitest";
import { clipCues } from "@/lib/captions/cues";
import { wordRange } from "@/lib/captions/cut";
import { subtitleWords } from "@/lib/captions/subtitles";
import { reframeOps, type ReframePlan } from "@/lib/editor/reframe";
import { frameOfMoment } from "@/lib/editor/scenes";
import { duckOps, separateAudioOps } from "@/lib/editor/sound";
import { sourceSeconds } from "@/lib/render/source-time";
import type { CaptionWord, Clip, TimelineDoc } from "@/lib/timeline";
import { sampleDoc } from "../editor/fixtures";
import { UP, media, ramped } from "../helpers/ramp";

const w = (t: string, s: number, e: number): CaptionWord => ({ t, s, e });
// The ramp UP (as recorded to three times as fast over 60 frames) has played 45 frames of footage at frame 30 and 120
// at frame 60. A word at 1.5 to 2 seconds of the file (frames 45 to 60) is heard from frame 30.
const WORDS = [w("one", 0, 400), w("two", 1500, 2000), w("three", 3500, 3900), w("late", 4200, 4600)];

describe("a file's words on a clip whose speed is keyed", () => {
  it("show on the frames where the curve plays them", () => {
    const clip = ramped(UP, { captions: true });
    const cues = clipCues(clip, WORDS, 30, "word");
    expect(cues.map((cue) => cue.text)).toEqual(["one", "two", "three"]); // "late" is past the 4 seconds it plays
    const [, two] = cues;
    expect(two.start).toBe(30);
    // The picture on the word's first frame is the file at the word's first moment, within a frame of the clip.
    expect(Math.abs(sourceSeconds(clip, two.start, 30) - 1.5)).toBeLessThan(2 / 30);
    // A straight clip at twice the speed, which plays the same footage in all, would have shown it at frame 22.
    expect(clipCues(media({ speed: 2, captions: true }), WORDS, 30, "word")[1].start).toBe(22);
  });
  it("are made again when only the curve changes", () => {
    const before = clipCues(ramped(UP), WORDS, 30, "word");
    const after = clipCues(ramped([{ at: 0, value: 3 }, { at: 60, value: 1 }]), WORDS, 30, "word");
    expect(after[1].start).not.toBe(before[1].start);
    expect(after[1].start).toBe(16); // three times as fast at first: 45 frames of footage are played early in frame 16
  });
  it("are cut where the curve plays them", () => {
    expect(wordRange(ramped(UP), WORDS[1], 30)).toEqual({ clipId: "c1", from: 30, to: 38 }); // frames 45 to 60 of the file, at about twice the speed
    expect(wordRange(ramped(UP), WORDS[3], 30)).toBeNull();
  });
  it("come from a subtitle file at the moments of its file the curve plays", () => {
    // A line over the clip's second half second to its end: the file from 22.5 frames in... to the end of its footage.
    const words = subtitleWords(ramped(UP), [{ from: 1000, to: 2000, text: "Hi you" }], 30);
    expect(words).toEqual([
      { t: "Hi", s: 1500, e: 2750 }, // from 45 frames of footage (1.5 s) to 120 (4 s), shared evenly
      { t: "you", s: 2750, e: 4000 },
    ]);
  });
});

describe("the editor's readers of a file's own time, on a clip whose speed is keyed", () => {
  it("place a moment of the file on the frame that shows it", () => {
    expect(frameOfMoment(ramped(UP, { start: 100 }), 1.5, 30)).toBe(130);
    expect(frameOfMoment(ramped(UP, { start: 100 }), 4, 30)).toBe(160);
    expect(frameOfMoment(media({ start: 100, speed: 2 }), 1.5, 30)).toBe(123); // 22.5 frames in, rounded up
  });
  it("key a reframe on the clip's frames that show the file's frames found", () => {
    const clip = ramped(UP);
    const plan = { ok: true, clip, axis: "x", shown: 1.5, first: 0, last: 120 } as Extract<ReframePlan, { ok: true }>;
    const found = [{ sourceFrame: 0, u: 0.2, v: 0.5 }, { sourceFrame: 45, u: 0.8, v: 0.5 }, { sourceFrame: 117, u: 0.3, v: 0.5 }, { sourceFrame: 500, u: 0.9, v: 0.5 }];
    const [op] = reframeOps(plan, found);
    const keys = (op as unknown as { patch: { keyframes: { x: { at: number }[] } } }).patch.keyframes.x;
    expect(keys.map((k) => k.at)).toEqual([0, 30, 59]); // 117 frames of footage are played on frame 59
  });
  it("duck music under speech where the curve plays the words", () => {
    const doc: TimelineDoc = sampleDoc();
    doc.tracks[0].clips = [ramped(UP, { id: "talk", assetId: "speech" }) as Clip];
    doc.tracks[3].clips = [media({ id: "music", type: "audio", assetId: "song", duration: 90 }) as Clip];
    doc.captions = { ...doc.captions!, transcripts: { speech: [WORDS[1]] } };
    const ducked = duckOps(doc, ["music"]);
    expect(ducked.ok).toBe(true);
    const keys = ducked.ok ? (ducked.ops[0] as unknown as { patch: { keyframes: { volume: { at: number; value: number }[] } } }).patch.keyframes.volume : [];
    // Down on frame 30, where the word starts along the curve, and still down on its last frame, 37.
    expect(keys.filter((k) => k.value < 1).map((k) => k.at)).toEqual([30, 37]);
  });
  it("give a video's separated sound the same speed curve", () => {
    const doc: TimelineDoc = sampleDoc();
    doc.tracks[0].clips = [ramped(UP, { id: "talk" }) as Clip];
    const separated = separateAudioOps(doc, ["talk"], () => "new");
    expect(separated.ok).toBe(true);
    const added = separated.ok ? separated.ops.find((op) => op.op === "add_clip") : undefined;
    expect(added && added.op === "add_clip" ? added.clip : null).toMatchObject({ type: "audio", duration: 60, in: 0, speed: 1, keyframes: { speed: UP } });
    // A clip with one speed gets no keyframes of any kind.
    doc.tracks[0].clips = [media({ id: "talk", speed: 2 }) as Clip];
    const plain = separateAudioOps(doc, ["talk"], () => "new");
    const plainAdded = plain.ok ? plain.ops.find((op) => op.op === "add_clip") : undefined;
    expect(plainAdded && plainAdded.op === "add_clip" && "keyframes" in plainAdded.clip).toBe(false);
  });
});
