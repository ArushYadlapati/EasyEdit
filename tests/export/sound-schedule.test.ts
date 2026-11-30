import { describe, expect, it } from "vitest";
import { frameCount } from "@/lib/export/schedule";
import { NO_FX } from "@/lib/audio/clean-dsp";
import { ringSeconds } from "@/lib/audio/ring";
import { SOURCE_MARGIN_SECONDS, soundEnd, soundSchedule, sourceAt, voiceWindow } from "@/lib/export/sound-schedule";
import { sourceSeconds } from "@/lib/render/source-time";
import { DEFAULT_TRANSFORM, type Clip, type MediaClip, type TimelineDoc } from "@/lib/timeline";
import { text, video } from "../editor/fixtures";
import { docWithCaptions } from "../helpers/docs";

const S = 48_000;
const song = (id: string, start: number, duration: number, extra: Record<string, unknown> = {}) =>
  video(id, start, duration, { type: "audio", assetId: "song", ...extra });
// v1 holds the video clips, a1 the audio clips
function doc(v1: Clip[] = [], a1: Clip[] = []): TimelineDoc {
  const d = docWithCaptions("short_9x16");
  d.tracks[0].clips = v1;
  d.tracks[3].clips = a1;
  return d;
}
const ids = (d: TimelineDoc, sounds: Record<string, string>) => soundSchedule(d, sounds, 30, S).voices.map((v) => v.clipIds);

describe("where each clip sounds", () => {
  it("puts a clip on the samples of its frames and starts its file at its in point", () => {
    const s = soundSchedule(doc([video("c1", 2, 3, { in: 30 })]), { c1: "prev-a" }, 30, S);
    expect(s.voices).toEqual([{ clipIds: ["c1"], fileId: "prev-a", start: 3_200, end: 8_000, in: 30, speed: 1, gain: 1, fadeIn: 0, fadeOut: 0 }]);
    const [v] = s.voices;
    expect([sourceAt(s, v, 3_200, 44_100), sourceAt(s, v, 3_200, S), sourceAt(s, v, 3_201, S)]).toEqual([44_100, 48_000, 48_001]);
  });

  it("is sourceSeconds made continuous, at any speed", () => {
    const clip = video("c1", 2, 30, { in: 7, speed: 1.5 }) as MediaClip;
    const s = soundSchedule(doc([clip]), { c1: "f" }, 30, S);
    for (const frame of [2, 3, 17, 31]) {
      expect(sourceAt(s, s.voices[0], frame * 1_600, 44_100)).toBeCloseTo(44_100 * sourceSeconds(clip, frame, 30), 9);
    }
    expect(sourceAt(s, s.voices[0], 3_200 + S, S)).toBe(83_200); // 11,200 + 48,000 × 1.5
  });

  it("computes every position from sample numbers, so ten minutes in is as exact as the first sample", () => {
    const s = soundSchedule(doc([], [song("m1", 0, 18_000)]), { m1: "song" }, 30, S);
    expect(sourceAt(s, s.voices[0], 28_799_999, 44_100)).toBe((28_799_999 * 44_100) / 48_000);
  });

  it("rounds sample edges up at a frame rate that does not divide 48,000", () => {
    const s = soundSchedule(doc([video("c1", 1, 2)]), { c1: "f" }, 7, S);
    expect([s.voices[0].start, s.voices[0].end]).toEqual([6_858, 20_572]); // ceil(48,000 / 7), ceil(144,000 / 7)
  });

  it("reads a little of the file around each voice, more at higher speeds, never before 0", () => {
    expect(SOURCE_MARGIN_SECONDS).toBe(0.05);
    const at = (clip: Clip) => { const s = soundSchedule(doc([clip]), { c1: "f" }, 30, S); return voiceWindow(s, s.voices[0]); };
    const one = at(video("c1", 0, 60, { in: 30 }));
    expect([one.from, one.to].map((t) => +t.toFixed(9))).toEqual([0.95, 3.05]);
    expect(at(video("c1", 0, 60)).from).toBe(0);
    const fast = at(video("c1", 0, 30, { in: 30, speed: 2 }));
    expect([fast.from, fast.to].map((t) => +t.toFixed(9))).toEqual([0.9, 3.1]);
  });

  it("multiplies before it divides, for edges and for places in the file", () => {
    const s = soundSchedule(doc([video("c1", 31, 2)], [song("m1", 0, 30, { speed: 1.5 })]), { c1: "f", m1: "song" }, 30, S);
    expect([s.voices[0].start, s.voices[0].end]).toEqual([49_600, 52_800]); // (31 / 30) × 48,000 rounds up to 49,601
    expect(sourceAt(s, s.voices[1], 7, 44_100)).toBe((7 * 1.5 * 44_100) / 48_000);
  });

  it("keeps the margin at its least below speed 1", () => {
    const s = soundSchedule(doc([video("c1", 0, 60, { in: 30, speed: 0.5 })]), { c1: "f" }, 30, S);
    const { from, to } = voiceWindow(s, s.voices[0]);
    expect([from, to].map((t) => +t.toFixed(9))).toEqual([0.95, 2.05]);
  });

  it("makes the export longer for a sound past the last picture", () => {
    expect(frameCount(doc([], [song("m1", 0, 90)]))).toBe(90);
  });
});

describe("the whole mix's volume", () => {
  it("is carried by the schedule only when the project has set it away from 1", () => {
    const plain = doc([], [song("m1", 0, 30)]);
    expect("volume" in soundSchedule(plain, { m1: "song" }, 30, S)).toBe(false);
    expect("volume" in soundSchedule({ ...plain, mix: { volume: 1 } }, { m1: "song" }, 30, S)).toBe(false);
    expect(soundSchedule({ ...plain, mix: { volume: 0.5 } }, { m1: "song" }, 30, S).volume).toBe(0.5);
    // It is the mix's, not a clip's: the voices are as they were.
    expect(soundSchedule({ ...plain, mix: { volume: 0.5 } }, { m1: "song" }, 30, S).voices).toEqual(soundSchedule(plain, { m1: "song" }, 30, S).voices);
  });
});

describe("which clips sound", () => {
  it("follows the preview: a hidden video track is silent, a hidden audio track sounds, an invisible video sounds", () => {
    const d = doc([video("c1", 0, 30, { transform: { ...DEFAULT_TRANSFORM, opacity: 0 } })], [song("m1", 0, 30)]);
    d.tracks[3].hidden = true;
    expect(ids(d, { c1: "f1", m1: "f2" })).toEqual([["c1"], ["m1"]]);
    d.tracks[0].hidden = true;
    expect(ids(d, { c1: "f1", m1: "f2" })).toEqual([["m1"]]);
  });

  it("leaves out a clip with no file, a muted track, volume 0, a picture, and a speed that does not sound", () => {
    expect(ids(doc([video("c1", 0, 30)]), {})).toEqual([]);
    const muted = doc([], [song("m1", 0, 30)]);
    muted.tracks[3].muted = true;
    expect(ids(muted, { m1: "f" })).toEqual([]);
    const v1 = [video("c1", 0, 30, { volume: 0 }), video("i1", 30, 30, { type: "image" }), video("c3", 60, 30, { speed: 20 })];
    expect(ids(doc(v1), { c1: "f", i1: "f", c3: "f" })).toEqual([]);
  });

  it("plays at the shared gain, above 1 for a clip turned up", () => {
    const s = soundSchedule(doc([], [song("m1", 0, 30, { volume: 1.5 }), song("m2", 60, 30, { volume: 0.25 })]), { m1: "f", m2: "f" }, 30, S);
    expect(s.voices.map((v) => v.gain)).toEqual([1.5, 0.25]);
  });

  it("gives a voice its clip's fades in samples, cut to the clip's length as the preview cuts them", () => {
    const clips = [song("m1", 0, 30, { fadeIn: 15, fadeOut: 6 }), song("m2", 60, 30, { fadeIn: 45, fadeOut: 10 })];
    const s = soundSchedule(doc([], clips), { m1: "f", m2: "f" }, 30, S);
    expect(s.voices.map((v) => [v.fadeIn, v.fadeOut])).toEqual([[24_000, 9_600], [48_000, 0]]);
  });
});

describe("seamless runs and file lifetimes", () => {
  it("merges a run of clips that continue one another into one voice", () => {
    const split = soundSchedule(doc([video("c1", 0, 30), video("c2", 30, 30, { in: 30 })]), { c1: "prev-a", c2: "prev-a" }, 30, S);
    expect(split.voices).toEqual([{ clipIds: ["c1", "c2"], fileId: "prev-a", start: 0, end: 96_000, in: 0, speed: 1, gain: 1, fadeIn: 0, fadeOut: 0 }]);
    const fast = [song("m1", 0, 30, { speed: 2 }), song("m2", 30, 30, { in: 60, speed: 2 }), song("m3", 60, 10, { in: 120, speed: 2 })];
    expect(ids(doc([], fast), { m1: "s", m2: "s", m3: "s" })).toEqual([["m1", "m2", "m3"]]);
  });

  it("keeps clips apart that do not continue one another", () => {
    const c1 = video("c1", 0, 30);
    for (const [why, c2, file] of [
      ["a gap", video("c2", 31, 30, { in: 31 }), "prev-a"],
      ["another in point", video("c2", 30, 30, { in: 31 }), "prev-a"],
      ["another volume", video("c2", 30, 30, { in: 30, volume: 0.5 }), "prev-a"],
      ["a fade in at the cut", video("c2", 30, 30, { in: 30, fadeIn: 5 }), "prev-a"],
      ["another speed", video("c2", 30, 30, { in: 30, speed: 2 }), "prev-a"],
      ["another file", video("c2", 30, 30, { in: 30 }), "prev-b"],
    ] as const) {
      expect(ids(doc([c1, c2]), { c1: "prev-a", c2: file }), why).toEqual([["c1"], ["c2"]]);
    }
    // split at frame 3 of a speed-1.5 clip: the second half starts at in round(4.5) = 4, not at 4.5
    expect(ids(doc([video("c1", 0, 3, { speed: 1.5 }), video("c2", 3, 7, { in: 4, speed: 1.5 })]), { c1: "f", c2: "f" })).toEqual([["c1"], ["c2"]]);
    // one file on two tracks
    expect(ids(doc([video("c1", 0, 30)], [song("m1", 30, 30, { in: 30 })]), { c1: "f", m1: "f" })).toEqual([["c1"], ["m1"]]);
  });

  it("keeps apart a clip after a gap even when its in point carries on", () => {
    expect(ids(doc([video("c1", 0, 30), video("c2", 31, 30, { in: 30 })]), { c1: "f", c2: "f" })).toEqual([["c1"], ["c2"]]);
  });

  it("says the last block each file is heard in", () => {
    const s = soundSchedule(doc([video("c1", 0, 45)], [song("m1", 0, 30)]), { c1: "prev-a", m1: "song" }, 30, S);
    expect(s.lastBlock).toEqual({ "prev-a": 1, song: 0 }); // 72,000 samples reach block 1; 48,000 end on block 0's edge
  });

  it("keeps a file to the last block of its latest voice, whatever the voices' order", () => {
    const s = soundSchedule(doc([video("c1", 0, 45)], [song("m1", 0, 30)]), { c1: "f", m1: "f" }, 30, S);
    expect(s.lastBlock).toEqual({ f: 1 });
  });
});

describe("a clip's echo and reverb ringing on after it", () => {
  // The project runs on for ten seconds, as a picture after the sound would make it: a title on t1.
  const runOn = (d: TimelineDoc, frames = 300) => {
    d.tracks[1].clips = [text("t", 0, frames)];
    return d;
  };
  const voice = (...a1: Clip[]) => soundSchedule(runOn(doc([], a1)), Object.fromEntries(a1.map((c) => [c.id, "song"])), 30, S).voices;

  it("gives its voice the samples it rings for, as long as the clip's settings ring, and no field for one that does not ring", () => {
    const echo = { echo: 0.5, echoTime: 0.2 };
    const [v] = voice(song("m1", 0, 30, { sound: echo }));
    expect(v.ring).toBe(Math.round(ringSeconds({ ...NO_FX, ...echo }) * S));
    expect(v.ring).toBe(76_800); // eight repeats of a fifth of a second
    expect(soundEnd(v)).toBe(48_000 + 76_800);
    const [room] = voice(song("m1", 0, 30, { sound: { reverb: 0.3, reverbSize: 1 } }));
    expect(room.ring).toBe(3 * S); // a hall, held to three seconds
    for (const plain of [song("m1", 0, 30), song("m1", 0, 30, { sound: { compress: 0.5, width: 1 } }), song("m1", 0, 30, { sound: { echoTime: 1, reverbSize: 1 } })]) {
      const [p] = voice(plain);
      expect("ring" in p).toBe(false);
      expect(soundEnd(p)).toBe(p.end);
    }
  });

  it("gives none to a clip that fades out, since its fade takes the echo and the reverb down with it", () => {
    const [v] = voice(song("m1", 0, 30, { sound: { reverb: 0.8 }, fadeOut: 10 }));
    expect("ring" in v).toBe(false);
    // A fade in alone leaves it ringing.
    expect(voice(song("m1", 0, 30, { sound: { reverb: 0.8 }, fadeIn: 10 }))[0].ring).toBeGreaterThan(0);
  });

  it("rings a seamless run as its last clip does, and reads its file no further for it", () => {
    const sound = { echo: 0.4, echoTime: 0.1 };
    const [run] = voice(song("m1", 0, 30, { sound }), song("m2", 30, 30, { in: 30, sound }));
    expect(run.clipIds).toEqual(["m1", "m2"]);
    expect(run.ring).toBe(Math.round(0.8 * S));
    const [faded] = voice(song("m1", 0, 30, { sound }), song("m2", 30, 30, { in: 30, sound, fadeOut: 5 }));
    expect(faded.clipIds).toEqual(["m1", "m2"]);
    expect("ring" in faded).toBe(false);
    // The file is read only as far as the clip goes, and let go of where it was before.
    const s = soundSchedule(runOn(doc([], [song("m1", 0, 30, { sound })])), { m1: "song" }, 30, S);
    expect(voiceWindow(s, s.voices[0]).to).toBeCloseTo(1 + SOURCE_MARGIN_SECONDS, 9);
    expect(s.lastBlock).toEqual({ song: 0 });
  });

  it("rings no further than the project goes, so the sound track's last samples are the ring's eased end", () => {
    const sound = { echo: 0.5, echoTime: 0.25 }; // two seconds of repeats
    const song1 = song("m1", 0, 30, { sound });
    const at = (frames: number) => soundSchedule(runOn(doc([], [song1]), frames), { m1: "song" }, 30, S).voices[0];
    expect(at(300).ring).toBe(2 * S);
    expect(at(40).ring).toBe(16_000); // the ten frames left
    expect(soundEnd(at(40))).toBe(frameCount(runOn(doc([], [song1]), 40)) * 1_600);
    // A clip that ends the project rings for none.
    const last = soundSchedule(doc([], [song1]), { m1: "song" }, 30, S).voices[0];
    expect("ring" in last).toBe(false);
  });
});
