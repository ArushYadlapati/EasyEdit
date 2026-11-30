import { AudioSample } from "mediabunny";
import { describe, expect, it } from "vitest";
import { NO_FX, createChain } from "@/lib/audio/clean-dsp";
import { EDGE_RAMP_SAMPLES, edgeGain, type VoicePart } from "@/lib/export/mix";
import { sincKernel } from "@/lib/export/resample";
import { audioBlocks } from "@/lib/export/schedule";
import { rampFootage, soundSchedule, sourceAt, voiceWindow, type SoundSchedule } from "@/lib/export/sound-schedule";
import type { SoundPacket } from "@/lib/export/source-ring";
import { createVoicePlayer } from "@/lib/export/voice";
import { WSOLA, createStretcher } from "@/lib/export/wsola";
import type { Clip, Keyframe } from "@/lib/timeline";
import { levelDb, maxDiff, planar, tone, zeroCrossHz } from "./audio-helpers";
import { docWithCaptions } from "../helpers/docs";
import { UP, media, ramped } from "../helpers/ramp";
import { text } from "../editor/fixtures";

const K = sincKernel();
const RATE = 48_000;
const PER_FRAME = RATE / 30;

function decoded(planes: Float32Array[], rate: number): AudioSample[] {
  const list: AudioSample[] = [];
  for (let at = 0; at < planes[0].length; at += 1_024) {
    const n = Math.min(1_024, planes[0].length - at);
    list.push(new AudioSample({ data: planar(planes.map((p) => p.slice(at, at + n))), format: "f32-planar", numberOfChannels: planes.length, sampleRate: rate, timestamp: at / rate }));
  }
  return list;
}
function reader(list: SoundPacket[]): AsyncIterator<SoundPacket> {
  let taken = 0;
  return {
    async next() { return taken < list.length ? { done: false, value: list[taken++] } : { done: true, value: undefined }; },
    async return() { return { done: true, value: undefined }; },
  };
}
function onAudio(...clips: Clip[]) {
  const d = docWithCaptions("short_9x16");
  d.tracks[3].clips = clips;
  return d;
}
const song = (keys: Keyframe[] | null, extra: Record<string, unknown> = {}) =>
  (keys ? ramped(keys, { id: "m1", type: "audio", assetId: "song", ...extra }) : media({ id: "m1", type: "audio", assetId: "song", ...extra })) as Clip;
const schedule = (...clips: Clip[]) => soundSchedule(onAudio(...clips), Object.fromEntries(clips.map((c) => [c.id, "song"])), 30, RATE);
async function play(s: SoundSchedule, file: Float32Array, totalFrames: number, rate = RATE) {
  const players = s.voices.map((voice) => createVoicePlayer(s, voice, reader(decoded([file], rate)), K));
  const blocks = audioBlocks(totalFrames, s.fps, s.sampleRate);
  const left = new Float32Array(blocks.reduce((n, b) => n + b.sampleCount, 0));
  for (const block of blocks) {
    const parts = (await Promise.all(players.map((p) => p.render(block)))).filter((p): p is VoicePart => p !== null);
    for (const part of parts) for (let i = 0; i < part.left.length; i++) left[block.startSample + part.at + i] += part.left[i];
  }
  players.forEach((p) => p.stop());
  return left;
}

// The stream index a ramp from as recorded to three times as fast over two seconds reaches at an output sample.
const upPlace = (output: number) => rampFootage({ fps: 30, sampleRate: RATE }, UP, output) * PER_FRAME;
const a440 = (_ch: 0 | 1, i: number) => (i >= 0 ? 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE) : 0);
function stretched(tempo: number | ((output: number) => number), count: number, read = a440) {
  const out = { left: new Float32Array(count), right: new Float32Array(count) };
  createStretcher(tempo, read, count).render(out, count);
  return out.left;
}

describe("the stretcher, given a place in place of one tempo", () => {
  it("gives the same samples for a place that is one tempo as for that tempo", () => {
    for (const tempo of [2, 0.5, 1.37]) {
      expect(maxDiff(stretched((o) => o * tempo, 30_000), stretched(tempo, 30_000))).toBe(0);
    }
  });
  it("keeps the pitch all the way along a ramp from as recorded to three times as fast", () => {
    const out = stretched(upPlace, 96_000);
    // Read near the start (about as recorded), the middle (twice) and the end (three times): 440 Hz each time, where
    // playing the file faster without the stretcher would give 440, 880 and 1,320.
    for (const from of [2_000, 44_000, 84_000]) {
      expect(Math.abs(zeroCrossHz(out.subarray(from, from + 10_000), RATE) - 440), `from ${from}`).toBeLessThan(4);
      expect(levelDb(out, from, from + 10_000)).toBeGreaterThan(-12);
    }
  });
  it("is hearing the place the ramp has reached: a click in the file sounds where the curve plays it", () => {
    // One short burst of noise in a silent stream, at the index the ramp reaches one second in (45 frames of footage).
    const at = Math.round(upPlace(RATE));
    expect(at).toBe(45 * PER_FRAME);
    const burst = (_ch: 0 | 1, i: number) => (i >= at && i < at + 200 ? 0.9 * (((i * 7_919) % 13) / 6.5 - 1) : 0);
    const out = stretched(upPlace, 96_000, burst);
    let loudest = 0;
    for (let i = 0; i < out.length; i++) if (Math.abs(out[i]) > Math.abs(out[loudest])) loudest = i;
    // Within the stretcher's own reach: a frame and its search either side.
    expect(Math.abs(loudest - RATE)).toBeLessThan(WSOLA.frame + WSOLA.search);
    // A straight clip at twice the speed, which uses the same footage in all, would have sounded it a quarter second earlier.
    const straight = stretched(2, 96_000, burst);
    let early = 0;
    for (let i = 0; i < straight.length; i++) if (Math.abs(straight[i]) > Math.abs(straight[early])) early = i;
    expect(Math.abs(early - 36_000)).toBeLessThan(WSOLA.frame + WSOLA.search);
  });
  it("reads no further than the footage the ramp uses", () => {
    let highest = 0;
    const out = { left: new Float32Array(96_000), right: new Float32Array(96_000) };
    const s = createStretcher(upPlace, (_ch, i) => { highest = Math.max(highest, i); return 0; }, 96_000);
    expect(s.needs(96_000)).toBeLessThanOrEqual(Math.ceil(upPlace(96_000)) + WSOLA.frame + WSOLA.search);
    s.render(out, 96_000);
    expect(highest).toBeLessThan(120 * PER_FRAME); // 120 frames of footage: the mean of 1 and 3, for 60 frames
  });
});

describe("the sound schedule of a clip whose speed is keyed", () => {
  it("is one voice that carries the speed keyframes", () => {
    const s = schedule(song(UP, { start: 30, in: 15 }));
    expect(s.voices).toHaveLength(1);
    expect(s.voices[0]).toMatchObject({ clipIds: ["m1"], start: 48_000, end: 144_000, in: 15, ramp: UP });
  });
  it("is an ordinary voice when the keyframes all say one speed", () => {
    const flat = schedule(song([{ at: 0, value: 2 }, { at: 40, value: 2, ease: "ease_in" }, { at: 90, value: 2 }], { start: 30, in: 15 }));
    const plain = schedule(song(null, { start: 30, in: 15, speed: 2 }));
    expect(flat.voices).toEqual(plain.voices);
    expect(flat.voices[0].ramp).toBeUndefined();
  });
  it("leaves a clip with one speed exactly as it was", () => {
    expect(schedule(song(null, { speed: 2 })).voices[0]).toEqual({ clipIds: ["m1"], fileId: "song", start: 0, end: 96_000, in: 0, speed: 2, gain: 1, fadeIn: 0, fadeOut: 0 });
  });
  it("never joins a keyed clip to the clip that continues it", () => {
    const first = song(UP, { id: "m1", start: 0, duration: 60, in: 0 });
    const second = media({ id: "m2", type: "audio", assetId: "song", start: 60, duration: 30, in: 120, speed: 3 }) as Clip;
    expect(schedule(first, second).voices.map((v) => v.clipIds)).toEqual([["m1"], ["m2"]]);
  });
  it("places the voice in its file by the footage under the curve", () => {
    const s = schedule(song(UP, { start: 30, in: 15 }));
    const [voice] = s.voices;
    expect(sourceAt(s, voice, voice.start, 48_000)).toBe(15 * PER_FRAME);
    expect(sourceAt(s, voice, voice.start + 48_000, 48_000)).toBeCloseTo((15 + 45) * PER_FRAME, 6);
    expect(sourceAt(s, voice, voice.end, 48_000)).toBeCloseTo((15 + 120) * PER_FRAME, 6);
    expect(sourceAt(s, voice, voice.end, 44_100)).toBeCloseTo(((15 + 120) * 44_100) / 30, 6);
    // What it reads of the file: from its in point to the end of its footage, with room for its fastest speed.
    const window = voiceWindow(s, voice);
    expect(window.from).toBeCloseTo(0.5 - 0.15, 9);
    expect(window.to).toBeCloseTo(4.5 + 0.15, 9);
  });
});

describe("a voice whose speed is keyed, from decoded packets", () => {
  it("plays its footage along the curve at the file's own pitch", async () => {
    const file = tone(440, RATE, 5 * RATE);
    const out = await play(schedule(song(UP)), file, 60);
    for (const from of [2_000, 44_000, 84_000]) expect(Math.abs(zeroCrossHz(out.subarray(from, from + 10_000), RATE) - 440), `from ${from}`).toBeLessThan(4);
  });
  it("plays exactly as the stretcher does along the same place, across block edges", async () => {
    const file = tone(440, RATE, 5 * RATE);
    const out = await play(schedule(song(UP)), file, 60);
    const ref = stretched(upPlace, 96_000, (_ch, m) => (m >= 0 && m < file.length ? file[m] : 0));
    expect(maxDiff(out.subarray(192, 95_808), ref.subarray(192, 95_808))).toBeLessThan(1e-6); // inside the edge ramps
  });
  it("sounds nothing of the file before its in point or after the last of its footage", async () => {
    // Loud noise everywhere but the 120 frames of footage the clip plays, from frame 30 of the file.
    const from = 30 * PER_FRAME;
    const to = from + 120 * PER_FRAME;
    const file = Float32Array.from({ length: 400_000 }, (_, j) => (j >= from && j < to ? 0 : 0.9 * ((Math.sin(j * 12.9898) * 43_758.5453) % 1)));
    const heard = await play(schedule(song(UP, { in: 30 })), file, 60);
    expect(heard.findIndex((v) => v !== 0)).toBe(-1);
  });
  it("rings on past its end through its echo, as a clip with one speed does: the curve's sound eased out, then silence through the echo", async () => {
    const file = tone(440, RATE, 5 * RATE);
    const sound = { echo: 0.5, echoTime: 0.25 };
    // The project runs on past the clip, so the ring is heard whole: a title over 150 frames.
    const d = onAudio(song(UP, { sound }));
    d.tracks[1].clips = [text("t", 0, 150)];
    const s = soundSchedule(d, { m1: "song" }, 30, RATE);
    const [voice] = s.voices;
    expect(voice.ramp).toEqual(UP);
    expect(voice.ring).toBe(2 * RATE); // eight repeats a quarter of a second apart
    const length = voice.end - voice.start;
    const total = length + voice.ring!;
    const out = await play(s, file, 150);
    // By hand: the stretcher along the curve with its last 4 ms eased out, silence after it, the echo over all of it in
    // one go, then the edge ramps at the voice's start and at the end of its ring.
    const left = new Float32Array(total);
    left.set(stretched(upPlace, length, (_ch, m) => (m >= 0 && m < file.length ? file[m] : 0)));
    for (let i = length - EDGE_RAMP_SAMPLES; i < length; i++) left[i] *= edgeGain(i, length);
    const right = left.slice();
    const chain = createChain(RATE);
    chain.set({ ...NO_FX, ...sound });
    chain.process(left, right);
    for (let i = 0; i < total; i++) left[i] *= edgeGain(i, total);
    expect(maxDiff(out.subarray(0, total), left)).toBeLessThan(1e-6);
    // Heard after the clip as its first repeat, and nothing at all after the ring.
    expect(levelDb(out.subarray(length + 12_000, length + 13_000))).toBeGreaterThan(-40);
    expect(out.subarray(total).every((x) => x === 0)).toBe(true);
  });
  it("follows a curve that slows to a tenth and races to sixteen times, in a 44.1 kHz file, without reading behind what it kept", async () => {
    // About 760 frames of footage in 75: as much of the file as a clip at ten times the speed would read.
    const keys: Keyframe[] = [{ at: 0, value: 16, ease: "ease_in_out" }, { at: 20, value: 0.1, curve: [0.4, 0, 0.2, 1] }, { at: 55, value: 16 }];
    const s = schedule(song(keys, { duration: 75 }));
    const player = createVoicePlayer(s, s.voices[0], reader(decoded([tone(440, 44_100, 44_100 * 30)], 44_100)), K);
    const out = new Float32Array(75 * PER_FRAME);
    for (const block of audioBlocks(75, 30, RATE)) {
      const part = await player.render(block); // a RangeError here is a read behind what the stage or the ring dropped
      if (part) out.set(part.left, block.startSample + part.at);
      expect(player.held()).toBeLessThan(400_000);
    }
    player.stop();
    // Slow in the middle and fast at the end, it is still 440 Hz.
    expect(Math.abs(zeroCrossHz(out.subarray(32_000, 42_000), RATE) - 440)).toBeLessThan(6);
    expect(Math.abs(zeroCrossHz(out.subarray(100_000, 110_000), RATE) - 440)).toBeLessThan(12);
  });
});
