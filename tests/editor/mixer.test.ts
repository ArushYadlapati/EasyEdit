import { describe, expect, it } from "vitest";
import { clipFieldOps, clipFieldValue, fieldContext } from "@/lib/editor/inspector-fields";
import { mediaWants, ringingAt } from "@/lib/editor/media-plan";
import { findClip } from "@/lib/editor/store";
import { applyGain } from "@/lib/export/mix";
import { mixVolumeOps } from "@/lib/editor/sound";
import { soundSchedule } from "@/lib/export/sound-schedule";
import { clipFadeAt, clipSound, fxOf, gainAt, panGains, panOf, ringOf, soundGain, trackGain } from "@/lib/render/clip-sound";
import { applyOps, prepareOps, type MediaClip, type Op, type OpInput, type TimelineDoc } from "@/lib/timeline";
import { sampleDoc, text, video } from "./fixtures";

// The sample project (v1: c1 0-30, c2 30-60) with a song m1 on a1.
function songDoc(extra: Record<string, unknown> = {}): TimelineDoc {
  const d = sampleDoc();
  d.tracks[3].clips = [video("m1", 0, 300, { type: "audio", assetId: "song", ...extra })];
  return d;
}
const run = (d: TimelineDoc, ops: OpInput[]) => applyOps(d, prepareOps(ops));
const roundTrip = (inverse: Op[]): Op[] => JSON.parse(JSON.stringify(inverse));
const m1 = (d: TimelineDoc) => findClip(d, "m1")!.clip as MediaClip;
const near = (a: number[], b: number[]) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 6));

describe("a track's volume", () => {
  it("is 1 until it is set, and an undo takes it back there", () => {
    const d = songDoc();
    expect(trackGain(d.tracks[3])).toBe(1);
    const set = run(d, [{ op: "update_track", trackId: "a1", patch: { volume: 0.5 } }]);
    expect(set.doc.tracks[3].volume).toBe(0.5);
    expect(set.inverse).toEqual([{ op: "update_track", trackId: "a1", patch: { volume: 1 }, expect: { volume: 0.5 } }]);
    expect(trackGain(applyOps(set.doc, roundTrip(set.inverse)).doc.tracks[3])).toBe(1);
    expect(() => run(d, [{ op: "update_track", trackId: "a1", patch: { volume: 9 } }])).toThrow();
    // A track never touched expects 1.
    expect(() => run(d, [{ op: "update_track", trackId: "a1", patch: { volume: 2 }, expect: { volume: 1 } }])).not.toThrow();
    expect(() => run(d, [{ op: "update_track", trackId: "a1", patch: { volume: 2 }, expect: { volume: 0.3 } }])).toThrow();
  });

  it("leaves a rename's undo as it was", () => {
    const renamed = run(songDoc(), [{ op: "update_track", trackId: "a1", patch: { name: "Music" } }]);
    expect(renamed.inverse).toEqual([{ op: "update_track", trackId: "a1", patch: { name: "Audio 1" }, expect: { name: "Music" } }]);
    expect(renamed.doc.tracks[3].volume).toBeUndefined();
  });

  it("scales every clip on the track, in the preview and the export, keyframes too", () => {
    const d = run(songDoc({ volume: 0.8 }), [{ op: "update_track", trackId: "a1", patch: { volume: 0.5 } }]).doc;
    expect(soundGain(d.tracks[3], m1(d))).toBeCloseTo(0.4);
    expect(gainAt(d.tracks[3], m1(d), 10)).toBeCloseTo(0.4);
    expect(mediaWants(d, 10, { playing: true, rate: 1 }).find((w) => w.clipId === "m1")!.volume).toBeCloseTo(0.4);
    expect(clipSound(d.tracks[3], m1(d))!.gain).toBeCloseTo(0.4);
    const keyed = run(d, [{ op: "update_clip", clipId: "m1", patch: { keyframes: { volume: [{ at: 0, value: 1 }, { at: 100, value: 0 }] } } }]).doc;
    expect(gainAt(keyed.tracks[3], m1(keyed), 50)).toBeCloseTo(0.25);
    expect(clipSound(keyed.tracks[3], m1(keyed))).toEqual({ gain: 0.5 }); // the keyframes shape it from there
    const silent = run(d, [{ op: "update_track", trackId: "a1", patch: { volume: 0 } }]).doc;
    expect(clipSound(silent.tracks[3], m1(silent))).toBeNull();
  });
});

describe("the whole mix's volume, as the inspector sets it", () => {
  it("is one set_mix, rounded to whole percents and kept within silent and four times", () => {
    const d = songDoc();
    expect(mixVolumeOps(d, 0.5)).toEqual([{ op: "set_mix", patch: { volume: 0.5 } }]);
    expect(mixVolumeOps(d, 0.333333)).toEqual([{ op: "set_mix", patch: { volume: 0.33 } }]);
    expect(mixVolumeOps(d, 9)).toEqual([{ op: "set_mix", patch: { volume: 4 } }]);
    expect(mixVolumeOps(d, -1)).toEqual([{ op: "set_mix", patch: { volume: 0 } }]);
  });

  it("is nothing to do where the mix is already there, a project that never set it being at 1", () => {
    const d = songDoc();
    expect(mixVolumeOps(d, 1)).toEqual([]);
    const quiet = run(d, mixVolumeOps(d, 0.5)).doc;
    expect(mixVolumeOps(quiet, 0.5)).toEqual([]);
    expect(mixVolumeOps(quiet, 1)).toEqual([{ op: "set_mix", patch: { volume: 1 } }]);
    expect(mixVolumeOps(d, Number.NaN)).toEqual([]);
  });
});

describe("a clip's pan", () => {
  it("is set on clips that sound, within −1 and 1, and undone to the middle", () => {
    const d = songDoc();
    const set = run(d, [{ op: "update_clip", clipId: "m1", patch: { pan: -0.5 } }]);
    expect(panOf(m1(set.doc))).toBe(-0.5);
    expect(panOf(m1(applyOps(set.doc, roundTrip(set.inverse)).doc))).toBe(0);
    expect(() => run(d, [{ op: "update_clip", clipId: "m1", patch: { pan: 2 } }])).toThrow(/pan/);
    expect(() => run(d, [{ op: "update_clip", clipId: "x1", patch: { pan: 0.5 } }])).toThrow(/"pan" is not allowed on a text clip/);
    expect(panOf(d.tracks[1].clips[0])).toBe(0);
  });

  it("moves a stereo sound as a browser's panner does", () => {
    expect(panGains(0)).toEqual({ ll: 1, lr: 0, rl: 0, rr: 1 });
    // All the way left: both sides come out of the left, nothing out of the right.
    const left = panGains(-1);
    near([left.ll, left.lr, left.rl, left.rr], [1, 1, 0, 0]);
    const right = panGains(1);
    near([right.ll, right.lr, right.rl, right.rr], [0, 0, 1, 1]);
    const half = panGains(0.5);
    near([half.ll, half.lr, half.rl, half.rr], [Math.SQRT1_2, 0, Math.SQRT1_2, 1]);
    expect(panGains(5)).toEqual(panGains(1));
  });

  it("reaches the preview only when it is off the middle, and the export's voice", () => {
    const plain = mediaWants(songDoc(), 10, { playing: true, rate: 1 }).find((w) => w.clipId === "m1")!;
    expect("pan" in plain).toBe(false);
    const d = songDoc({ pan: 0.25 });
    expect(mediaWants(d, 10, { playing: true, rate: 1 }).find((w) => w.clipId === "m1")!.pan).toBe(0.25);
    expect(soundSchedule(d, { m1: "f" }, 30, 48_000).voices.find((v) => v.clipIds[0] === "m1")!.pan).toBe(0.25);
    expect(soundSchedule(songDoc(), { m1: "f" }, 30, 48_000).voices.find((v) => v.clipIds[0] === "m1")!.pan).toBeUndefined();
  });

  it("two clips that would run on as one voice stay two when their pans differ", () => {
    const d = sampleDoc();
    d.tracks[0].clips = [video("c1", 0, 30), video("c2", 30, 30, { in: 30, pan: 0.5 })];
    expect(soundSchedule(d, { c1: "f", c2: "f" }, 30, 48_000).voices).toHaveLength(2);
  });

  it("the export moves each sample the same way", () => {
    const part = () => ({ at: 0, left: Float32Array.of(1, 1), right: Float32Array.of(0.5, 0.5) });
    const left = part();
    // Far from the voice's ends, at half gain, all the way left: the right side joins the left.
    applyGain(left, 0.5, 500_000, 1_000_000, undefined, undefined, -1);
    near([...left.left, ...left.right], [0.75, 0.75, 0, 0]);
    const right = part();
    applyGain(right, 1, 500_000, 1_000_000, undefined, undefined, 1);
    near([...right.left, ...right.right], [0, 0, 1.5, 1.5]);
    const centre = part();
    applyGain(centre, 1, 500_000, 1_000_000);
    expect([...centre.left, ...centre.right]).toEqual([1, 1, 0.5, 0.5]);
  });

  it("is a percent in the inspector, left below 0 and right above", () => {
    const d = songDoc({ pan: -0.3 });
    expect(clipFieldValue(m1(d), "pan", fieldContext(d, m1(d)))).toBe("-30");
    expect(clipFieldOps(m1(d), "pan", "250", fieldContext(d, m1(d)))).toEqual([{ op: "update_clip", clipId: "m1", patch: { pan: 1 } }]);
    expect(clipFieldOps(m1(d), "pan", "-30", fieldContext(d, m1(d)))).toEqual([]);
    expect(clipFieldOps(d.tracks[1].clips[0], "pan", "10", fieldContext(d, d.tracks[1].clips[0]))).toBeNull();
  });
});

describe("a clip's echo and reverb ringing on, in the preview as in the export", () => {
  // A song from 0 to 300 with an echo: eight repeats a quarter of a second apart ring for two seconds, 60 frames. A
  // title on t1 runs the project on to frame 600, so the export has room to ring it.
  const runOn = (d: TimelineDoc) => {
    d.tracks[1].clips.push(text("x3", 300, 300));
    return d;
  };
  const echoing = (extra: Record<string, unknown> = {}) => runOn(songDoc({ sound: { echo: 0.5, echoTime: 0.25 }, ...extra }));
  const playing = { playing: true, rate: 1 };

  it("lasts from the clip's end for as long as the export rings it, while playing forward", () => {
    const d = echoing();
    expect(ringOf(m1(d))).toBe(2);
    expect(soundSchedule(d, { m1: "song" }, 30, 48_000).voices[0].ring).toBe(2 * 48_000);
    expect(ringingAt(d, 299, playing)).toEqual([]); // still playing itself
    expect(ringingAt(d, 300, playing)).toEqual([{ clipId: "m1", volume: 1, fx: fxOf(m1(d)) }]);
    expect(ringingAt(d, 359, playing).map((r) => r.clipId)).toEqual(["m1"]);
    expect(ringingAt(d, 360, playing)).toEqual([]);
    // Played twice as fast, the playhead covers twice the frames in the time it rings.
    expect(ringingAt(d, 419, { playing: true, rate: 2 }).map((r) => r.clipId)).toEqual(["m1"]);
    expect(ringingAt(d, 420, { playing: true, rate: 2 })).toEqual([]);
    // Paused, or played backward, nothing rings on.
    expect(ringingAt(d, 300, { playing: false, rate: 1 })).toEqual([]);
    expect(ringingAt(d, 300, { playing: true, rate: -1 })).toEqual([]);
  });

  it("is at the gain the clip ends at, its keyframes and track counted in, and with its pan", () => {
    const d = echoing({ pan: 0.5, keyframes: { volume: [{ at: 0, value: 1 }, { at: 300, value: 0.4 }] } });
    d.tracks[3].volume = 0.5;
    const [ring] = ringingAt(d, 310, playing);
    expect(ring.volume).toBeCloseTo(0.2, 12);
    expect(ring.volume).toBe(gainAt(d.tracks[3], m1(d), 300));
    expect(ring.pan).toBe(0.5);
    // The export's ring is under the same gain: the voice's keyframes held at their last, times its track.
    const [voice] = soundSchedule(d, { m1: "song" }, 30, 48_000).voices;
    const part = { at: 0, left: new Float32Array(10).fill(1), right: new Float32Array(10).fill(1) };
    applyGain(part, voice.gain, voice.end - voice.start + 48_000, voice.end - voice.start, undefined, voice.envelope, 0, voice.ring);
    expect(part.left[0]).toBeCloseTo(0.2, 6);
    // Keys that go on past the clip's end (an end trim leaves them there) are held where the clip ends, in both.
    const past = echoing({ keyframes: { volume: [{ at: 0, value: 1 }, { at: 600, value: 0 }] } });
    past.tracks[3].volume = 0.5;
    expect(ringingAt(past, 310, playing)[0].volume).toBeCloseTo(0.25, 12);
    const [held] = soundSchedule(past, { m1: "song" }, 30, 48_000).voices;
    for (const after of [1, 24_000, 95_000]) {
      const later = { at: 0, left: new Float32Array(10).fill(1), right: new Float32Array(10).fill(1) };
      applyGain(later, held.gain, held.end - held.start + after, held.end - held.start, undefined, held.envelope, 0, held.ring);
      expect(later.left[0]).toBeCloseTo(0.25, 6);
    }
  });

  it("follows the export's run where the next clip carries the sound on: a fade out on the run's last piece takes the ring down with it", () => {
    // m1 split at 150: the right piece m2 carries the same file on to 195, here fading out over its last 30 frames.
    // m1's echo rings from 150 to 210.
    const split = (extra: Record<string, unknown> = {}) => {
      const d = echoing();
      const sound = { echo: 0.5, echoTime: 0.25 };
      d.tracks[3].clips = [video("m1", 0, 150, { type: "audio", assetId: "song", sound }), video("m2", 150, 45, { type: "audio", assetId: "song", in: 150, sound, ...extra })];
      return d;
    };
    const faded = split({ fadeOut: 30 });
    // The export makes the two one voice, faded at its end and ringing for none.
    const [voice] = soundSchedule(faded, { m1: "song", m2: "song" }, 30, 48_000).voices;
    expect(voice.clipIds).toEqual(["m1", "m2"]);
    expect("ring" in voice).toBe(false);
    // The left piece's echo is heard on under the right piece, by the same fade, and stops where the run does.
    expect(ringingAt(faded, 160, playing)).toEqual([{ clipId: "m1", volume: 1, fx: fxOf(m1(faded)) }]);
    const fading = ringingAt(faded, 185, playing);
    expect(fading.map((r) => r.clipId)).toEqual(["m1"]);
    expect(fading[0].volume).toBeCloseTo(clipFadeAt(findClip(faded, "m2")!.clip as MediaClip, 185), 12);
    expect(fading[0].volume).toBeLessThan(0.3);
    expect(ringingAt(faded, 195, playing)).toEqual([]);
    expect(ringingAt(faded, 200, playing)).toEqual([]);
    // Without the fade the run rings on after its end, the left piece's echo with it, as the export's one voice does.
    const plain = split();
    expect(soundSchedule(plain, { m1: "song", m2: "song" }, 30, 48_000).voices[0].ring).toBe(2 * 48_000);
    expect(ringingAt(plain, 185, playing)).toEqual([{ clipId: "m1", volume: 1, fx: fxOf(m1(plain)) }]);
    expect(ringingAt(plain, 200, playing).map((r) => r.clipId)).toEqual(["m1", "m2"]);
    // A next clip of another file is a sound of its own: the left piece rings over it whatever it does.
    const other = split({ fadeOut: 30, assetId: "other" });
    expect(ringingAt(other, 185, playing)).toEqual([{ clipId: "m1", volume: 1, fx: fxOf(m1(other)) }]);
    expect(ringingAt(other, 200, playing).map((r) => r.clipId)).toEqual(["m1"]);
    // A right piece whose speed changes along it is a voice of its own in the export, so the left piece rings over it
    // unfaded and on past it, in the preview as in the export.
    const ramped = split({ fadeOut: 30, keyframes: { speed: [{ at: 0, value: 1 }, { at: 44, value: 2 }] } });
    const voices = soundSchedule(ramped, { m1: "song", m2: "song" }, 30, 48_000).voices;
    expect(voices.map((v) => v.clipIds)).toEqual([["m1"], ["m2"]]);
    expect(voices[0].ring).toBe(2 * 48_000);
    expect(ringingAt(ramped, 185, playing)).toEqual([{ clipId: "m1", volume: 1, fx: fxOf(m1(ramped)) }]);
    expect(ringingAt(ramped, 200, playing).map((r) => r.clipId)).toEqual(["m1"]);
    // Keyframes that all say one speed are that speed: the two still carry on as one.
    const steady = split({ fadeOut: 30, keyframes: { speed: [{ at: 0, value: 1 }] } });
    expect(soundSchedule(steady, { m1: "song", m2: "song" }, 30, 48_000).voices.map((v) => v.clipIds)).toEqual([["m1", "m2"]]);
    expect(ringingAt(steady, 195, playing)).toEqual([]);
  });

  it("is none for a clip that fades out, a clip without an echo or reverb, a muted track or one turned down to nothing", () => {
    expect(ringingAt(echoing({ fadeOut: 15 }), 300, playing)).toEqual([]);
    expect(ringingAt(songDoc({ sound: { echoTime: 1, reverbSize: 1, compress: 0.5 } }), 300, playing)).toEqual([]);
    const muted = echoing();
    muted.tracks[3].muted = true;
    expect(ringingAt(muted, 300, playing)).toEqual([]);
    expect(ringingAt(echoing({ volume: 0 }), 300, playing)).toEqual([]);
    // Nor a clip played faster than an element can play it, which was never heard.
    expect(ringingAt(echoing({ speed: 16, duration: 300 }), 300, { playing: true, rate: 2 })).toEqual([]);
  });

  it("reads no sound settings of a clip that has not ended, or ended longer ago than any ring lasts, on the frames it plays", () => {
    // At 500: c1 and c2 ended 440 and more frames ago, past the longest ring (RING_SECONDS_MAX, 90 frames here), and c3
    // plays on under the playhead. None of them can ring there, so a long project's clean-up costs nothing a frame.
    const d = echoing();
    d.tracks[0].clips.push(video("c3", 450, 150));
    let reads = 0;
    for (const clip of d.tracks[0].clips) {
      Object.defineProperty(clip, "sound", { enumerable: true, get: () => (reads++, { lowCut: true, gate: 0.3, compress: 0.5, echo: 0.5 }) });
    }
    expect(ringingAt(d, 500, playing)).toEqual([]);
    expect(reads).toBe(0);
    // Ones that ended within the longest ring are still asked, and ring for as long as their own echo does.
    expect(ringingAt(d, 61, playing).map((r) => r.clipId)).toEqual(["c1", "c2"]);
    expect(reads).toBeGreaterThan(0);
  });

  it("goes by the speed a keyed clip ends at, not the speed it waits with, as its element played it", () => {
    // Keyed from as recorded up to eight times by its end: at one and a half times the playhead's speed its element ran
    // at twelve times by the end and was heard; at four times it ran past what an element can play and was not.
    const ramped = echoing({ keyframes: { speed: [{ at: 0, value: 1 }, { at: 299, value: 8 }] } });
    expect(ringingAt(ramped, 300, { playing: true, rate: 1.5 }).map((r) => r.clipId)).toEqual(["m1"]);
    expect(ringingAt(ramped, 300, { playing: true, rate: 4 })).toEqual([]);
    // Keyed slow, whatever its own speed while it waits: heard at twice the playhead's speed, and the export rings it.
    const slow = echoing({ speed: 16, keyframes: { speed: [{ at: 0, value: 0.5 }] } });
    expect(soundSchedule(slow, { m1: "song" }, 30, 48_000).voices[0].ring).toBe(2 * 48_000);
    expect(ringingAt(slow, 300, { playing: true, rate: 2 }).map((r) => r.clipId)).toEqual(["m1"]);
  });
});
