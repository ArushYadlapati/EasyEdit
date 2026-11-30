import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LIMIT_CEILING } from "@/lib/audio/clean-dsp";
import { BUILT_IN_SOUNDS, SFX_SAMPLE_RATE, SOUND_GROUPS, builtInAsset, builtInAssets, builtInFact, builtInSound, isBuiltInSound, soundSamples, type SoundId } from "@/lib/audio/sfx-catalogue";
import { renderSound } from "@/lib/audio/sfx-synth";
import { playbackFileFor } from "@/lib/media/playback";
import { as16Bit, brightness, energy, loudestStretch, peak, shareBelow } from "./spectrum";

// Nobody can listen to these in a test, so each is measured for what an ear would notice: how loud it gets, whether
// it clicks at its ends, where its hit falls, and whether it is bright, dark, rising or steady as its name says.

const RATE = SFX_SAMPLE_RATE;
const MS = RATE / 1000;
const made = new Map<string, [Float32Array, Float32Array]>();
// Each sound is made once for the whole file.
function sidesOf(id: SoundId): [Float32Array, Float32Array] {
  if (!made.has(id)) made.set(id, renderSound(id)!.sides);
  return made.get(id)!;
}
// Both sides as one, the way a phone's single speaker plays them.
function mono(id: SoundId): Float32Array {
  const [left, right] = sidesOf(id);
  return left.map((x, i) => (x + right[i]) / 2);
}
const seconds = (s: number) => Math.round(s * RATE);
const sound = (id: SoundId) => builtInSound(id)!;
const bright = (id: SoundId, from = 0, to = sound(id).seconds) => brightness(mono(id), RATE, seconds(from), seconds(to));
const power = (id: SoundId, from: number, to: number) => energy(sidesOf(id), seconds(from), seconds(to));
const loudest = (id: SoundId, ms: number) => loudestStretch(sidesOf(id), RATE, ms * MS).energy;
// How the two sides sit against each other, as shares of one side's power. apart: what is left when one is taken
// from the other, 0 when they are the same and 2 when they have nothing in common. together: what one speaker playing
// both gives, 1 when they are the same and a half when they have nothing in common.
function width(id: SoundId): { apart: number; together: number } {
  const [left, right] = sidesOf(id);
  const each = energy([left, right], 0, left.length) / 2;
  return { apart: energy([left.map((x, i) => x - right[i])], 0, left.length) / each, together: energy([mono(id)], 0, left.length) / each };
}

describe("the built-in sound kit's list", () => {
  it("has about two dozen sounds in five groups, each with an id, a name, a length and an anchor inside it", () => {
    expect(BUILT_IN_SOUNDS).toHaveLength(25);
    expect(SOUND_GROUPS.map((g) => g.name)).toEqual(["Whooshes", "Impacts", "Risers", "Tension", "Small sounds"]);
    expect(new Set(BUILT_IN_SOUNDS.map((s) => s.id)).size).toBe(25);
    expect(new Set(BUILT_IN_SOUNDS.map((s) => s.name)).size).toBe(25);
    for (const s of BUILT_IN_SOUNDS) {
      expect(s.id, s.id).toMatch(/^sfx:[a-z]+(-[a-z]+)?$/);
      expect(SOUND_GROUPS.map((g) => g.id), s.id).toContain(s.group);
      expect(s.seconds, s.id).toBeGreaterThan(0);
      expect(s.seconds, s.id).toBeLessThanOrEqual(8);
      expect(Math.round(s.seconds * 1000), s.id).toBe(s.seconds * 1000); // a whole number of milliseconds
      expect(s.anchor, s.id).toBeGreaterThanOrEqual(0);
      expect(s.anchor, s.id).toBeLessThan(s.seconds);
    }
    // Every group has something in it.
    for (const group of SOUND_GROUPS) expect(BUILT_IN_SOUNDS.some((s) => s.group === group.id), group.id).toBe(true);
  });

  it("holds every kind of sound the kit promises", () => {
    expect(BUILT_IN_SOUNDS.map((s) => s.id).sort()).toEqual([
      "sfx:boom",
      "sfx:braam-high",
      "sfx:braam-low",
      "sfx:clock",
      "sfx:drone-dark",
      "sfx:drone-tense",
      "sfx:glitch-long",
      "sfx:glitch-short",
      "sfx:heartbeat",
      "sfx:impact-deep",
      "sfx:impact-hard",
      "sfx:impact-metal",
      "sfx:pulse",
      "sfx:reverse-swell",
      "sfx:riser-long",
      "sfx:riser-short",
      "sfx:riser-tonal",
      "sfx:shimmer",
      "sfx:stinger",
      "sfx:sub-drop",
      "sfx:swish",
      "sfx:tick",
      "sfx:whoosh-deep",
      "sfx:whoosh-long",
      "sfx:whoosh-short",
    ]);
  });

  it("tells a built-in id from a library asset's by its form, whether or not the kit has it", () => {
    expect([isBuiltInSound("sfx:boom"), isBuiltInSound("sfx:taken-out"), isBuiltInSound("V1StGXR8_Z5jdHi6B-myT"), isBuiltInSound("local:a"), isBuiltInSound(null), isBuiltInSound(undefined)]).toEqual([true, true, false, false, false, false]);
    expect(builtInSound("sfx:boom")).toMatchObject({ name: "Boom", group: "impact" });
    expect(builtInSound("sfx:taken-out")).toBeUndefined();
    expect(builtInSound("boom")).toBeUndefined();
  });

  it("reads to the server as audio that is always ready, of the sound's own length", () => {
    expect(builtInFact("sfx:impact-deep")).toEqual({ id: "sfx:impact-deep", kind: "audio", ready: true, removed: false, durationMs: 2800 });
    expect(builtInFact("sfx:tick")!.durationMs).toBe(100);
    expect(builtInFact("sfx:taken-out")).toBeUndefined();
  });

  it("reads to the editor as a ready audio asset that plays its own file", () => {
    const asset = builtInAsset(sound("sfx:impact-deep"));
    expect(asset).toMatchObject({ id: "sfx:impact-deep", kind: "audio", name: "Impact, deep", fileName: "impact-deep.wav", status: "ready", removed: false, durationMs: 2800, hasAudio: true });
    expect(asset.sizeBytes).toBe(44 + 2.8 * 48_000 * 4);
    expect(playbackFileFor(asset)).toEqual({ fileId: "sfx:impact-deep", from: "original" });
    expect(Object.keys(builtInAssets())).toEqual(BUILT_IN_SOUNDS.map((s) => s.id));
  });

  it("makes nothing for an id the kit does not have", () => {
    expect(renderSound("sfx:taken-out")).toBeNull();
    expect(renderSound("boom")).toBeNull();
  });
});

describe("every built-in sound, as an ear would judge it", () => {
  for (const s of BUILT_IN_SOUNDS) {
    describe(s.id, () => {
      it("is as long as the list says, in stereo at 48 kHz, with no broken sample", () => {
        const out = renderSound(s.id)!;
        expect(out.sampleRate).toBe(48_000);
        expect(out.sides.map((side) => side.length)).toEqual([soundSamples(s), soundSamples(s)]);
        expect(soundSamples(s) / 48_000).toBeCloseTo(s.seconds, 9);
        for (const side of out.sides) expect(side.every((x) => Number.isFinite(x))).toBe(true);
      });

      it("is loud enough to hear and never passes the mix's ceiling", () => {
        expect(LIMIT_CEILING).toBe(0.891);
        expect(peak(sidesOf(s.id))).toBeLessThan(0.89);
        expect(peak(sidesOf(s.id))).toBeGreaterThan(0.25);
      });

      it("starts from nothing and ends in nothing, so it never clicks", () => {
        const sides = sidesOf(s.id);
        const most = peak(sides);
        const length = sides[0].length;
        for (const side of sides) {
          expect(Math.abs(side[0])).toBeLessThan(1 / 32768);
          expect(Math.abs(side[length - 1])).toBeLessThan(1 / 32768);
        }
        // The first quarter of a millisecond is still far below the sound's loudest, and so is the last millisecond.
        expect(peak(sides.map((side) => side.subarray(0, 12)))).toBeLessThan(0.06 * most);
        expect(peak(sides.map((side) => side.subarray(length - 48)))).toBeLessThan(0.01 * most);
      });

      it("is the same samples every time it is made", () => {
        const again = as16Bit(renderSound(s.id)!.sides);
        expect(Buffer.from(again.buffer).equals(Buffer.from(as16Bit(sidesOf(s.id)).buffer))).toBe(true);
      });

      it("still adds up when both sides are played on one speaker", () => {
        expect(width(s.id).together).toBeGreaterThan(0.4);
      });

      if (s.anchor > 0) {
        it("has its anchor on its loudest fiftieth of a second", () => {
          // The 20 ms around the anchor hold as much as any 20 ms of the sound, give or take a tenth.
          const around = energy(sidesOf(s.id), seconds(s.anchor) - 10 * MS, seconds(s.anchor) + 10 * MS);
          expect(around).toBeGreaterThan(0.9 * loudest(s.id, 20));
        });
      }
    });
  }

  it("a sound that hits at once keeps its first 4 ms empty, which is where the export eases every clip in", () => {
    const struck = BUILT_IN_SOUNDS.filter((s) => s.anchor > 0 && s.anchor < 0.05);
    expect(struck.map((s) => s.id)).toEqual([
      "sfx:impact-hard", "sfx:impact-deep", "sfx:impact-metal", "sfx:boom", "sfx:sub-drop", "sfx:braam-high", "sfx:braam-low", "sfx:heartbeat", "sfx:pulse", "sfx:clock", "sfx:tick",
      "sfx:glitch-short", "sfx:glitch-long", "sfx:shimmer",
    ]);
    for (const s of struck) {
      expect(peak(sidesOf(s.id).map((side) => side.subarray(0, 192))), s.id).toBe(0);
      // And the hit follows at once: within 30 ms the sound is at a third of its loudest or more.
      expect(peak(sidesOf(s.id).map((side) => side.subarray(0, 0.03 * RATE))), s.id).toBeGreaterThan(0.33 * peak(sidesOf(s.id)));
    }
  });

  it("no two of them are the same sound", () => {
    const prints = BUILT_IN_SOUNDS.map((s) => createHash("sha1").update(Buffer.from(as16Bit(sidesOf(s.id)).buffer)).digest("hex"));
    expect(new Set(prints).size).toBe(BUILT_IN_SOUNDS.length);
  });

  it("what moves or rings fills both sides, and what is low stays in the middle", () => {
    const wide: SoundId[] = ["sfx:whoosh-short", "sfx:whoosh-long", "sfx:whoosh-deep", "sfx:swish", "sfx:riser-short", "sfx:riser-long", "sfx:riser-tonal", "sfx:reverse-swell", "sfx:braam-high", "sfx:braam-low", "sfx:drone-dark", "sfx:drone-tense", "sfx:shimmer", "sfx:pulse", "sfx:impact-metal"];
    for (const id of wide) expect(width(id).apart, id).toBeGreaterThan(0.3);
    const middle: SoundId[] = ["sfx:boom", "sfx:sub-drop", "sfx:heartbeat", "sfx:impact-deep", "sfx:tick", "sfx:clock"];
    for (const id of middle) expect(width(id).apart, id).toBeLessThan(0.1);
  });
});

describe("what each kind of built-in sound does", () => {
  it.each(["sfx:whoosh-short", "sfx:whoosh-long", "sfx:whoosh-deep", "sfx:swish"] as const)("%s swells to its pass and falls away after it", (id) => {
    const { seconds: length, anchor } = sound(id);
    const pass = power(id, anchor - 0.1 * length, anchor + 0.1 * length);
    expect(power(id, 0, 0.15 * length)).toBeLessThan(0.1 * pass);
    expect(power(id, 0.85 * length, length)).toBeLessThan(0.1 * pass);
    // Its pitch climbs into the pass and drops after it, as something flying by does.
    expect(bright(id, anchor - 0.05 * length, anchor + 0.05 * length)).toBeGreaterThan(1.3 * bright(id, 0, 0.3 * anchor));
    expect(bright(id, anchor - 0.05 * length, anchor + 0.05 * length)).toBeGreaterThan(1.3 * bright(id, length - 0.3 * (length - anchor), length));
  });

  it("the deep whoosh is the darkest and the swish the brightest", () => {
    expect(bright("sfx:whoosh-deep")).toBeLessThan(0.6 * bright("sfx:whoosh-long"));
    expect(bright("sfx:whoosh-long")).toBeLessThan(bright("sfx:whoosh-short"));
    expect(bright("sfx:swish")).toBeGreaterThan(1.5 * bright("sfx:whoosh-short"));
  });

  it.each(["sfx:riser-short", "sfx:riser-long", "sfx:riser-tonal", "sfx:reverse-swell"] as const)("%s grows louder and brighter all the way to its anchor, then stops", (id) => {
    const { seconds: length, anchor } = sound(id);
    const third = anchor / 3;
    const [a, b, c] = [0, 1, 2].map((i) => ({ loud: power(id, i * third, (i + 1) * third), bright: bright(id, i * third, (i + 1) * third) }));
    expect(b.loud).toBeGreaterThan(1.5 * a.loud);
    expect(c.loud).toBeGreaterThan(1.5 * b.loud);
    expect(b.bright).toBeGreaterThan(a.bright);
    expect(c.bright).toBeGreaterThan(b.bright);
    expect(c.bright).toBeGreaterThan(1.5 * a.bright);
    // Nothing rings on after the top: what follows the anchor is a short way out.
    expect(length - anchor).toBeLessThanOrEqual(0.08);
  });

  it("the boom is nearly all below 80 Hz, with a hit at its start and a long tail", () => {
    expect(shareBelow(mono("sfx:boom"), RATE, 80)).toBeGreaterThan(0.6);
    expect(power("sfx:boom", 1, 1.1)).toBeGreaterThan(0.01 * loudest("sfx:boom", 100));
    expect(power("sfx:boom", 1, 1.1)).toBeLessThan(0.5 * loudest("sfx:boom", 100));
  });

  it("the sub drop is a low note that falls", () => {
    expect(shareBelow(mono("sfx:sub-drop"), RATE, 150)).toBeGreaterThan(0.85);
    expect(bright("sfx:sub-drop", 0, 0.25)).toBeGreaterThan(1.4 * bright("sfx:sub-drop", 1, 1.5));
  });

  it("the three impacts differ: the deep one is the lowest and longest, the metal one the brightest", () => {
    const low = (id: SoundId) => shareBelow(mono(id), RATE, 100);
    expect(low("sfx:impact-deep")).toBeGreaterThan(1.5 * low("sfx:impact-hard"));
    expect(bright("sfx:impact-metal")).toBeGreaterThan(1.3 * bright("sfx:impact-hard"));
    expect(bright("sfx:impact-hard")).toBeGreaterThan(bright("sfx:impact-deep"));
    // Each is a hit, then a tail: its loudest tenth of a second is its first, and two thirds of the way through it
    // has died to under a tenth of that.
    for (const id of ["sfx:impact-hard", "sfx:impact-deep", "sfx:impact-metal"] as const) {
      const first = loudestStretch(sidesOf(id), RATE, 100 * MS);
      expect(first.from, id).toBeLessThan(0.03 * RATE);
      const late = (2 / 3) * sound(id).seconds;
      expect(power(id, late, late + 0.1), id).toBeLessThan(0.1 * first.energy);
    }
  });

  it("the stinger swells for a third of a second, then hits", () => {
    const { anchor } = sound("sfx:stinger");
    const hit = power("sfx:stinger", anchor - 0.01, anchor + 0.01);
    expect(power("sfx:stinger", 0.05, 0.07)).toBeLessThan(0.01 * hit);
    expect(power("sfx:stinger", anchor - 0.06, anchor - 0.04)).toBeGreaterThan(0.002 * hit);
    expect(power("sfx:stinger", anchor - 0.06, anchor - 0.04)).toBeLessThan(0.3 * hit);
    expect(power("sfx:stinger", 0.05, 0.07)).toBeLessThan(power("sfx:stinger", anchor - 0.06, anchor - 0.04));
  });

  it("the horn blasts hold for a second or more, the low one lower than the high one", () => {
    for (const id of ["sfx:braam-high", "sfx:braam-low"] as const) {
      expect(power(id, 1, 1.1), id).toBeGreaterThan(0.1 * loudest(id, 100));
      expect(power(id, sound(id).seconds - 0.2, sound(id).seconds - 0.1), id).toBeLessThan(0.02 * loudest(id, 100));
    }
    expect(bright("sfx:braam-low")).toBeLessThan(0.75 * bright("sfx:braam-high"));
    expect(shareBelow(mono("sfx:braam-low"), RATE, 80)).toBeGreaterThan(2 * shareBelow(mono("sfx:braam-high"), RATE, 80));
  });

  // Whether the sound is heard at each of these moments and quiet between them. A sound that hits at once has
  // 5 ms of nothing before it, so each moment is that much later than the beat's own time.
  function beatsAt(id: SoundId, times: number[], width = 0.03) {
    const heard = times.map((t) => power(id, t + 0.005, t + 0.005 + width));
    const between = times.slice(0, -1).map((t, i) => power(id, (t + times[i + 1]) / 2 - width / 2 + width, (t + times[i + 1]) / 2 + width / 2 + width));
    return { heard, between };
  }

  it("the clock ticks eight times, half a second apart, the first a little the loudest", () => {
    const { heard, between } = beatsAt("sfx:clock", [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    for (const tick of heard) expect(tick).toBeGreaterThan(30 * Math.max(...between));
    for (const tick of heard.slice(1)) expect(tick).toBeLessThan(heard[0]);
    // A tick and a tock: neighbours are not the same pitch.
    expect(bright("sfx:clock", 0, 0.06)).toBeGreaterThan(1.1 * bright("sfx:clock", 0.5, 0.56));
  });

  it("the heartbeat is two beats, each a thump and a softer one a third of a second after", () => {
    const { heard, between } = beatsAt("sfx:heartbeat", [0, 0.3, 0.95, 1.25], 0.06);
    for (const thump of heard) expect(thump).toBeGreaterThan(8 * Math.max(...between));
    expect(heard[1]).toBeLessThan(0.7 * heard[0]);
    expect(heard[3]).toBeLessThan(0.7 * heard[2]);
    expect(heard[2]).toBeLessThan(heard[0]);
    expect(shareBelow(mono("sfx:heartbeat"), RATE, 250)).toBeGreaterThan(0.8);
  });

  it("the pulse beats four times, half a second apart", () => {
    const { heard, between } = beatsAt("sfx:pulse", [0, 0.5, 1, 1.5], 0.08);
    for (const beat of heard) expect(beat).toBeGreaterThan(8 * Math.max(...between));
    for (const beat of heard.slice(1)) expect(beat).toBeLessThan(heard[0]);
  });

  it.each(["sfx:drone-dark", "sfx:drone-tense"] as const)("%s fades in, holds steady with no hit, and fades out", (id) => {
    const { seconds: length } = sound(id);
    const middle: number[] = [];
    for (let t = 0.25 * length; t + 0.25 <= 0.75 * length; t += 0.25) middle.push(power(id, t, t + 0.25));
    const sorted = [...middle].sort((a, b) => a - b);
    const usual = sorted[Math.floor(sorted.length / 2)];
    // No quarter second of its middle is more than twice, or less than half, its usual loudness.
    expect(sorted.at(-1)!).toBeLessThan(2 * usual);
    expect(sorted[0]).toBeGreaterThan(0.5 * usual);
    expect(power(id, 0, 0.25)).toBeLessThan(0.05 * usual);
    expect(power(id, length - 0.25, length)).toBeLessThan(0.05 * usual);
    // And no instant of it stands out as a hit would.
    expect(loudest(id, 20)).toBeLessThan(4 * (usual * 0.02) / 0.25);
  });

  it("the dark drone is low and the tense one sits above it", () => {
    expect(bright("sfx:drone-dark")).toBeLessThan(300);
    expect(bright("sfx:drone-tense")).toBeGreaterThan(2 * bright("sfx:drone-dark"));
  });

  it("the tick is nearly all in its first 35 ms", () => {
    expect(power("sfx:tick", 0, 0.035)).toBeGreaterThan(0.95 * power("sfx:tick", 0, 0.1));
    expect(bright("sfx:tick")).toBeGreaterThan(1500);
  });

  it.each([["sfx:glitch-short", 1], ["sfx:glitch-long", 3]] as const)("%s stutters: it stops and starts again at least %i times", (id, stops) => {
    const { seconds: length } = sound(id);
    const loud = loudest(id, 5);
    // Each 5 ms of it is either heard or a gap; a gap that follows something heard, with more to come, is a stop.
    const heard: boolean[] = [];
    for (let t = 0; t + 0.005 <= length; t += 0.005) heard.push(power(id, t, t + 0.005) > 0.001 * loud);
    const last = heard.lastIndexOf(true);
    let count = 0;
    for (let i = 1; i < last; i++) if (heard[i - 1] && !heard[i]) count++;
    expect(count).toBeGreaterThanOrEqual(stops);
  });

  it("the shimmer sits high and rings on", () => {
    expect(bright("sfx:shimmer")).toBeGreaterThan(3000);
    expect(power("sfx:shimmer", 1, 1.2)).toBeGreaterThan(0.0005 * loudest("sfx:shimmer", 200));
  });
});
