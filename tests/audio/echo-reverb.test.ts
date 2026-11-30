import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ECHO_FEEDBACK,
  ECHO_SECONDS,
  NO_FX,
  REVERB_SIZE,
  createChain,
  echoSeconds,
  isPlainFx,
  reverbSeconds,
  type FxSettings,
} from "@/lib/audio/clean-dsp";
import { ECHO_REPEATS, RING_SECONDS_MAX, ringSeconds } from "@/lib/audio/ring";
import { brightness, peak, powerSpectrum } from "./spectrum";

// Nobody here can listen, so each test measures something an ear would judge: when a repeat comes back and how loud,
// how long a room rings and how evenly it dies, whether it is a wash or a rattle, whether it hums at one pitch.

const RATE = 48_000;
const fx = (over: Partial<FxSettings>): FxSettings => ({ ...NO_FX, ...over });
const db = (ratio: number) => 20 * Math.log10(Math.max(ratio, 1e-12));
const at = (seconds: number) => Math.round(seconds * RATE);
const rms = (samples: Float32Array, from = 0, to = samples.length) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, to - from));
};
// The same numbers every run: whole-number arithmetic only.
function noise(count: number, level = 0.25, seed = 7): Float32Array {
  let x = seed >>> 0;
  return Float32Array.from({ length: count }, () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return level * ((x / 4294967296) * 2 - 1);
  });
}
const silence = (seconds: number) => new Float32Array(at(seconds));
// A short beep at the start of `seconds` of silence.
function beep(seconds: number, hz = 1000, level = 0.5, length = 0.01): Float32Array {
  const out = silence(seconds);
  for (let i = 0; i < at(length); i++) out[i] = level * Math.sin((2 * Math.PI * hz * i) / RATE);
  return out;
}
// One click at the very start.
function click(seconds: number): Float32Array {
  const out = silence(seconds);
  out[0] = 1;
  return out;
}
// Both sides through the chain with these settings.
function through(settings: FxSettings, left: Float32Array, right: Float32Array = left): [Float32Array, Float32Array] {
  const chain = createChain(RATE);
  chain.set(settings);
  const out: [Float32Array, Float32Array] = [Float32Array.from(left), Float32Array.from(right)];
  chain.process(out[0], out[1]);
  return out;
}
// What the settings add to a sound: the output with the sound itself taken away.
function added(settings: FxSettings, input: Float32Array): [Float32Array, Float32Array] {
  const [left, right] = through(settings, input);
  return [left.map((x, i) => x - input[i]), right.map((x, i) => x - input[i])];
}

describe("an echo", () => {
  const BEEP = at(0.01);
  const level = (side: Float32Array, seconds: number) => rms(side, at(seconds), at(seconds) + BEEP);

  it("gives the sound back after its time at the amount set, then again and again, each about 8 dB under the last", () => {
    const [out] = through(fx({ echo: 0.5, echoTime: 0.3 }), beep(3));
    const dry = level(out, 0);
    expect(dry).toBeCloseTo(0.5 * Math.SQRT1_2, 2);
    expect(db(level(out, 0.3) / dry)).toBeGreaterThan(-7); // half as loud, less the little its top lost
    expect(db(level(out, 0.3) / dry)).toBeLessThan(-6);
    for (const k of [2, 3, 4, 5]) {
      const step = db(level(out, 0.3 * k) / level(out, 0.3 * (k - 1)));
      expect(step).toBeGreaterThan(db(ECHO_FEEDBACK) - 0.5);
      expect(step).toBeLessThan(db(ECHO_FEEDBACK) + 0.5);
    }
    // And silence between the repeats.
    expect(peak([out.subarray(at(0.05), at(0.29))])).toBeLessThan(1e-4);
    expect(peak([out.subarray(at(0.35), at(0.59))])).toBeLessThan(1e-4);
  });

  it("is as loud as it is turned up: the first repeat at full amount is the sound again, at a tenth barely there", () => {
    const first = (amount: number) => {
      const [out] = through(fx({ echo: amount, echoTime: 0.2 }), beep(1));
      return db(level(out, 0.2) / level(out, 0));
    };
    expect(first(1)).toBeGreaterThan(-1);
    expect(first(1)).toBeLessThan(0);
    expect(first(0.1)).toBeCloseTo(-20.2, 0);
    expect(first(0.25)).toBeGreaterThan(first(0.1));
  });

  it("comes back when its time says, from a twentieth of a second to a second and a half, and no other time is kept", () => {
    const firstAt = (seconds: number) => {
      const [out] = through(fx({ echo: 1, echoTime: seconds }), click(3.5));
      let loudest = 1;
      for (let i = 1; i < out.length; i++) if (Math.abs(out[i]) > Math.abs(out[loudest])) loudest = i;
      return loudest / RATE;
    };
    // One sample late at most: the repeat's top is rounded off, which moves its peak.
    for (const seconds of [0.05, 0.3, 0.75, 1.5]) expect(Math.abs(firstAt(seconds) - seconds)).toBeLessThan(2 / RATE);
    expect(Math.abs(firstAt(0.01) - 0.05)).toBeLessThan(2 / RATE);
    expect(Math.abs(firstAt(9) - 1.5)).toBeLessThan(2 / RATE);
    expect([echoSeconds(0.01), echoSeconds(0.4), echoSeconds(9), echoSeconds(Number.NaN)]).toEqual([0.05, 0.4, 1.5, ECHO_SECONDS]);
  });

  it("each repeat is a little duller than the last, as a far wall gives a sound back", () => {
    const burst = silence(2);
    burst.set(noise(at(0.05)));
    const [out] = added(fx({ echo: 1, echoTime: 0.3 }), burst);
    const bright = (k: number) => brightness(out, RATE, at(0.3 * k), at(0.3 * k + 0.05));
    expect(bright(1)).toBeGreaterThan(bright(2));
    expect(bright(2)).toBeGreaterThan(bright(3));
    expect(bright(3)).toBeGreaterThan(bright(4));
    expect(bright(1)).toBeGreaterThan(3000); // the first is still plainly the sound, not a thud
  });

  it("keeps a sound on the side it was on", () => {
    const [left, right] = through(fx({ echo: 0.6, echoTime: 0.1 }), beep(1), silence(1));
    expect(rms(left, at(0.1), at(0.11))).toBeGreaterThan(0.1);
    expect(peak([right])).toBe(0);
  });

  it("is gone after its eight repeats: what is left then is 60 dB under the first", () => {
    const [out] = through(fx({ echo: 1, echoTime: 0.2 }), beep(3));
    expect(ECHO_REPEATS).toBe(8);
    expect(db(level(out, 0.2 * (ECHO_REPEATS + 1)) / level(out, 0.2))).toBeLessThan(-60);
  });

  it("is not switched on by its time alone, and such a clip is not touched", () => {
    expect(isPlainFx(fx({ echoTime: 1 }))).toBe(true);
    expect(isPlainFx(fx({ echo: 0.01 }))).toBe(false);
    const input = noise(4800);
    expect(through(fx({ echoTime: 1 }), input)[0]).toEqual(input);
  });
});

describe("a reverb", () => {
  // What a click turns into: the room's own sound, both sides.
  const room = (size: number, seconds = 5) => added(fx({ reverb: 1, reverbSize: size }), click(seconds));
  // The seconds the ringing takes to fall 60 dB, read from its fall between 5 and 35 dB down (the usual measure).
  function decaySeconds([left, right]: [Float32Array, Float32Array], band?: (side: Float32Array) => Float32Array): number {
    const l = band ? band(left) : left;
    const r = band ? band(right) : right;
    const left60 = new Float64Array(l.length + 1); // the power still to come from each moment on
    for (let i = l.length - 1; i >= 0; i--) left60[i] = left60[i + 1] + l[i] * l[i] + r[i] * r[i];
    const when = (down: number) => {
      const floor = left60[0] * Math.pow(10, -down / 10);
      let i = 0;
      while (i < l.length && left60[i] > floor) i++;
      return i / RATE;
    };
    return (when(35) - when(5)) * 2;
  }
  // The part of a sound below about 500 Hz: a one-pole filter run twice.
  const lows = (side: Float32Array) => {
    const out = Float32Array.from(side);
    const k = 1 - Math.exp((-2 * Math.PI * 500) / RATE);
    for (let pass = 0; pass < 2; pass++) for (let i = 1, held = 0; i < out.length; i++) out[i] = held += k * (out[i] - held);
    return out;
  };

  it("rings for as long as its size says: a third of a second in a small room, about a second in the middle, three in a hall", () => {
    expect([reverbSeconds(0), reverbSeconds(1)].map((s) => +s.toFixed(3))).toEqual([0.3, 3]);
    expect(reverbSeconds(0.5)).toBeCloseTo(0.949, 3);
    expect(reverbSeconds(Number.NaN)).toBe(reverbSeconds(REVERB_SIZE));
    for (const size of [0, 0.5, 1]) {
      const wanted = reverbSeconds(size);
      // The low end rings the full time; the whole sound a little less, because its top dies sooner.
      expect(Math.abs(decaySeconds(room(size), lows) / wanted - 1)).toBeLessThan(0.12);
      expect(decaySeconds(room(size)) / wanted).toBeGreaterThan(0.75);
      expect(decaySeconds(room(size)) / wanted).toBeLessThan(1.05);
    }
    expect(decaySeconds(room(0.25))).toBeLessThan(decaySeconds(room(0.5)));
    expect(decaySeconds(room(0.5))).toBeLessThan(decaySeconds(room(0.75)));
  });

  it("starts at once and dies away evenly: no gap after the first reflections, no second swell", () => {
    for (const size of [0, 0.5, 1]) {
      const [left] = room(size, 2);
      let first = 0;
      while (Math.abs(left[first]) < 1e-5) first++;
      expect(first / RATE).toBeLessThan(0.015);
      // Its loudness in fiftieths of a second, in dB: after its loudest moment it only falls, give or take 3 dB.
      const steps = Math.floor(Math.min(1.9, reverbSeconds(size)) / 0.02);
      const loud = Array.from({ length: steps }, (_, i) => db(rms(left, at(i * 0.02), at((i + 1) * 0.02))));
      const top = loud.indexOf(Math.max(...loud));
      expect(top * 0.02).toBeLessThan(0.08);
      for (let i = top + 1; i < loud.length; i++) expect(loud[i], `size ${size} at ${i * 20} ms`).toBeLessThan(Math.min(...loud.slice(top, i)) + 3);
    }
  });

  it("is a wash, not a rattle: a tenth of a second in, its samples are spread as evenly as noise is", () => {
    // In noise, 31.7% of samples lie more than one deviation from zero. Separate echoes leave most samples near
    // zero, so far fewer do: this share, over what noise gives, is how dense the echoes are (1 is noise).
    const density = (side: Float32Array, seconds: number) => {
      const from = at(seconds);
      const to = from + at(0.05);
      const deviation = rms(side, from, to);
      let outside = 0;
      for (let i = from; i < to; i++) if (Math.abs(side[i]) > deviation) outside++;
      return outside / (to - from) / 0.3173;
    };
    for (const size of [0, 0.5, 1]) {
      const [left, right] = room(size, 1);
      for (const seconds of [0.1, 0.2]) {
        expect(density(left, seconds), `size ${size} at ${seconds}`).toBeGreaterThan(0.75);
        expect(density(right, seconds), `size ${size} at ${seconds}`).toBeGreaterThan(0.75);
      }
    }
  });

  it("does not hum at a pitch of its own: no one pitch stands further above its neighbours than chance puts one", () => {
    for (const size of [0.5, 1]) {
      const [left] = room(size, 3);
      const size2 = 65_536;
      const power = powerSpectrum(left.subarray(at(0.05), at(0.05) + size2), size2);
      // Octave by octave from 100 Hz: the tallest pitch over the average. Even noise gives 7 to 10 dB here.
      for (let hz = 100; hz < 8000; hz *= 2) {
        const from = Math.round((hz * size2) / RATE);
        const to = Math.round((2 * hz * size2) / RATE);
        let sum = 0;
        let most = 0;
        for (let i = from; i < to; i++) {
          sum += power[i];
          most = Math.max(most, power[i]);
        }
        expect(10 * Math.log10(most / (sum / (to - from))), `size ${size} from ${hz} Hz`).toBeLessThan(13);
      }
    }
  });

  it("at full amount is about as loud as a steady sound itself, in any room, and quieter in step with its amount", () => {
    const sound = noise(at(5));
    const beside = (settings: FxSettings) => {
      const [wet] = added(settings, sound);
      return db(rms(wet, at(4), at(5)) / rms(sound, at(4), at(5)));
    };
    for (const size of [0, 0.5, 1]) expect(Math.abs(beside(fx({ reverb: 1, reverbSize: size })))).toBeLessThan(2);
    expect(beside(fx({ reverb: 0.5 })) - beside(fx({ reverb: 1 }))).toBeCloseTo(-6.02, 1);
    expect(beside(fx({ reverb: 0.1 })) - beside(fx({ reverb: 1 }))).toBeCloseTo(-20, 1);
  });

  it("is wide: the two sides ring differently, and still add up whole on one speaker", () => {
    const [left, right] = room(0.5, 2);
    let both = 0;
    let l = 0;
    let r = 0;
    let sum = 0;
    for (let i = at(0.05); i < left.length; i++) {
      both += left[i] * right[i];
      l += left[i] * left[i];
      r += right[i] * right[i];
      sum += (left[i] + right[i]) ** 2;
    }
    expect(Math.abs(both / Math.sqrt(l * r))).toBeLessThan(0.2); // nearly unrelated
    expect(Math.abs(db(Math.sqrt(l / r)))).toBeLessThan(1.5); // as loud as each other
    expect(sum / (l + r)).toBeGreaterThan(0.7); // nothing cancels when they are added
  });

  it("loses its top first, as a real room does", () => {
    const [left] = room(1, 3);
    expect(brightness(left, RATE, at(0.02), at(0.22))).toBeGreaterThan(brightness(left, RATE, at(1), at(1.2)) * 1.5);
    expect(brightness(left, RATE, at(1), at(1.2))).toBeGreaterThan(brightness(left, RATE, at(2), at(2.2)));
  });

  it("dies away to nothing, stays in bounds under the loudest sound, and never makes a broken sample", () => {
    const [left, right] = room(1, 8);
    expect(db(rms(left, at(7.5), at(8)))).toBeLessThan(-150);
    const loud = noise(at(4), 1);
    const [l, r] = through(fx({ reverb: 1, reverbSize: 1, echo: 1, echoTime: 0.05 }), loud);
    expect(peak([l, r])).toBeLessThan(8);
    expect([...left, ...right, ...l].every((x) => Number.isFinite(x))).toBe(true);
  });

  it("is not switched on by its size alone, and such a clip is not touched", () => {
    expect(isPlainFx(fx({ reverbSize: 1 }))).toBe(true);
    expect(isPlainFx(fx({ reverb: 0.01 }))).toBe(false);
    const input = noise(4800);
    expect(through(fx({ reverbSize: 0.9 }), input)[0]).toEqual(input);
  });
});

describe("stereo width", () => {
  const left = noise(4800, 0.3, 11);
  const right = noise(4800, 0.3, 23);
  const close = (a: Float32Array, b: Float32Array) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 6));

  it("at −1 is one channel: both sides the same, each the two as recorded added and halved", () => {
    const [l, r] = through(fx({ width: -1 }), left, right);
    expect(l).toEqual(r);
    close(l, left.map((x, i) => (x + right[i]) / 2));
  });

  it("at 1 is wide: what the sides differ by is doubled, what they share is kept", () => {
    const [l, r] = through(fx({ width: 1 }), left, right);
    close(l.map((x, i) => x - r[i]), left.map((x, i) => 2 * (x - right[i])));
    close(l.map((x, i) => x + r[i]), left.map((x, i) => x + right[i]));
  });

  it("never changes what one speaker plays, at any width", () => {
    for (const width of [-1, -0.5, 0.3, 1]) {
      const [l, r] = through(fx({ width }), left, right);
      close(l.map((x, i) => x + r[i]), left.map((x, i) => x + right[i]));
    }
  });

  it("has nothing to widen in a sound that is the same on both sides", () => {
    const [l, r] = through(fx({ width: 1 }), left, left);
    close(l, left);
    close(r, left);
  });

  it("at 0 is as recorded: the clip is not touched, and a width past its ends is held at them", () => {
    expect(isPlainFx(fx({ width: 0 }))).toBe(true);
    expect([isPlainFx(fx({ width: 0.01 })), isPlainFx(fx({ width: -0.01 }))]).toEqual([false, false]);
    expect(through(fx({ width: 5 }), left, right)).toEqual(through(fx({ width: 1 }), left, right));
    expect(through(fx({ width: -5 }), left, right)).toEqual(through(fx({ width: -1 }), left, right));
  });

  it("comes last: at −1 a reverb's two sides are one too", () => {
    const [l, r] = through(fx({ reverb: 1, width: -1 }), click(0.5));
    expect(l).toEqual(r);
    expect(rms(l, at(0.1), at(0.2))).toBeGreaterThan(1e-4);
  });
});

describe("how long a clip rings on after it ends", () => {
  it("is nothing without an echo or a reverb, eight repeats for an echo, the room's own time for a reverb", () => {
    expect(ringSeconds(NO_FX)).toBe(0);
    expect(ringSeconds(fx({ compress: 1, width: 1, echoTime: 1, reverbSize: 1 }))).toBe(0);
    expect(ringSeconds(fx({ echo: 0.2, echoTime: 0.25 }))).toBe(2);
    expect(ringSeconds(fx({ echo: 0.2 }))).toBeCloseTo(8 * ECHO_SECONDS, 12);
    expect(ringSeconds(fx({ reverb: 0.3, reverbSize: 0 }))).toBeCloseTo(0.3, 12);
    expect(ringSeconds(fx({ reverb: 0.3 }))).toBe(reverbSeconds(REVERB_SIZE));
  });

  it("is one after the other with both on, and never more than three seconds", () => {
    expect(RING_SECONDS_MAX).toBe(3);
    expect(ringSeconds(fx({ echo: 0.5, echoTime: 0.1, reverb: 0.5, reverbSize: 0 }))).toBeCloseTo(0.8 + 0.3, 12);
    expect(ringSeconds(fx({ echo: 0.5, echoTime: 1.5 }))).toBe(3);
    expect(ringSeconds(fx({ reverb: 1, reverbSize: 1 }))).toBe(3);
    expect(ringSeconds(fx({ echo: 1, echoTime: 1, reverb: 1, reverbSize: 1 }))).toBe(3);
  });

  it("is long enough: silence fed in after the sound for that long takes a click's echo or reverb 55 dB down", () => {
    for (const settings of [fx({ echo: 0.5, echoTime: 0.2 }), fx({ reverb: 0.5, reverbSize: 0.3 }), fx({ reverb: 0.5, reverbSize: 0.8 }), fx({ echo: 0.4, echoTime: 0.1, reverb: 0.4, reverbSize: 0.4 })]) {
      const ring = ringSeconds(settings);
      const [wet] = added(settings, beep(ring + 1));
      const start = Math.max(...Array.from({ length: 20 }, (_, i) => rms(wet, at(i * 0.02), at((i + 1) * 0.02))));
      expect(db(rms(wet, at(ring), at(ring + 0.5)) / start), JSON.stringify(settings)).toBeLessThan(-55);
    }
  });
});

describe("an echo and a reverb while they play", () => {
  it("come out the same given in blocks as given whole, with everything on at once", () => {
    const settings = fx({ lowCut: true, compress: 0.4, echo: 0.5, echoTime: 0.07, reverb: 0.6, reverbSize: 0.2, width: 0.5 });
    const left = noise(20_000, 0.3, 3);
    const right = noise(20_000, 0.3, 5);
    const whole = through(settings, left, right);
    const chain = createChain(RATE);
    chain.set(settings);
    const l = Float32Array.from(left);
    const r = Float32Array.from(right);
    for (let from = 0; from < l.length; from += 128) chain.process(l.subarray(from, Math.min(l.length, from + 128)), r.subarray(from, Math.min(r.length, from + 128)));
    expect(l).toEqual(whole[0]);
    expect(r).toEqual(whole[1]);
  });

  it("say they ring while an echo or a reverb is on, and not otherwise", () => {
    const chain = createChain(RATE);
    expect(chain.rings()).toBe(false);
    chain.set(fx({ compress: 0.5, width: 1 }));
    expect(chain.rings()).toBe(false);
    chain.set(fx({ echo: 0.5 }));
    expect(chain.rings()).toBe(true);
    chain.set(fx({ compress: 0.5 }));
    expect(chain.rings()).toBe(false); // the echo was turned off before it held anything
    expect(createChain(RATE).rings()).toBe(false);
    const room = createChain(RATE);
    room.set(fx({ reverb: 0.5 }));
    expect(room.rings()).toBe(true);
  });

  it.each([
    ["an echo", fx({ echo: 0.8, echoTime: 0.1 })],
    ["a reverb", fx({ reverb: 0.8, reverbSize: 1 })],
  ])("%s turned off while it rings fades in a few hundredths of a second, with no click, and is then forgotten", (_name, settings) => {
    const chain = createChain(RATE);
    chain.set(settings);
    const sound = noise(at(0.5));
    chain.process(sound, Float32Array.from(sound));
    // Still ringing: silence in, sound out.
    const ringing = silence(0.05);
    chain.process(ringing, silence(0.05));
    expect(rms(ringing)).toBeGreaterThan(0.01);
    chain.set(NO_FX);
    expect(chain.rings()).toBe(true); // off, but not yet silent
    const fading = silence(0.2);
    chain.process(fading, silence(0.2));
    // It is not cut off where it was turned off: its first two thousandths of a second are still about as loud as its
    // last were. Then it is down by 40 dB within 60 ms, and nothing at all after 150.
    const turn = db(rms(fading, 0, 96) / rms(ringing, ringing.length - 96));
    expect(turn).toBeGreaterThan(-6);
    expect(turn).toBeLessThan(3);
    expect(db(rms(fading, at(0.06), at(0.08)) / rms(ringing))).toBeLessThan(-40);
    expect(peak([fading.subarray(at(0.15))])).toBe(0);
    expect(chain.rings()).toBe(false);
    // Turned on again later, it starts empty: silence in, silence out.
    chain.set(settings);
    const again = silence(0.5);
    chain.process(again, silence(0.5));
    expect(peak([again])).toBe(0);
  });

  it("an amount changed while it plays is eased to, not jumped to", () => {
    const chain = createChain(RATE);
    chain.set(fx({ echo: 0.2, echoTime: 0.05 }));
    const tone = (from: number, count: number) => Float32Array.from({ length: count }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 200 * (from + i)) / RATE));
    const a = tone(0, 9600);
    chain.process(a, Float32Array.from(a));
    chain.set(fx({ echo: 1, echoTime: 0.05 }));
    const b = tone(9600, 9600);
    chain.process(b, Float32Array.from(b));
    // One sample on from the last: a 200 Hz tone moves 0.008 a sample at this level, a jump would be 0.2.
    expect(Math.abs(b[0] - a[a.length - 1])).toBeLessThan(0.03);
    expect(rms(b, 4800)).toBeGreaterThan(rms(a, 4800) * 1.2); // and it did get louder
  });

  it("an echo's time changed while it rings fades the repeats on their way out, with no click, then comes back at the new time", () => {
    const chain = createChain(RATE);
    chain.set(fx({ echo: 0.5, echoTime: 0.3 }));
    // Half a second of a 220 Hz tone, in blocks of 128 as the worklet gives it, then its echo ringing on silence, up to
    // a moment where the tone and every repeat of it are near their top (the repeats come back in step with it).
    const sound = Float32Array.from({ length: at(0.5) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / RATE));
    const ringing = new Float32Array(at(0.4) + 55);
    const blocks = (left: Float32Array) => {
      const right = Float32Array.from(left);
      for (let from = 0; from < left.length; from += 128) chain.process(left.subarray(from, from + 128), right.subarray(from, from + 128));
    };
    blocks(Float32Array.from(sound));
    blocks(ringing);
    expect(rms(ringing, ringing.length - 1_280)).toBeGreaterThan(0.01); // still ringing when the time is changed
    const steps = (x: Float32Array, from = 1) => {
      let most = 0;
      for (let i = from; i < x.length; i++) most = Math.max(most, Math.abs(x[i] - x[i - 1]));
      return most;
    };
    // Dragged on by a hundredth of a second, as the field's scrub does: the step from the last sample to the next, and
    // every step after, are no larger than the ringing tone's own.
    chain.set(fx({ echo: 0.5, echoTime: 0.31 }));
    const after = new Float32Array(at(0.2));
    blocks(after);
    const tone = steps(ringing);
    expect(Math.abs(after[0] - ringing[ringing.length - 1])).toBeLessThanOrEqual(tone);
    expect(steps(after)).toBeLessThanOrEqual(tone);
    expect(peak([after.subarray(at(0.15))])).toBe(0); // the old repeats are gone
    // Then a click comes back 0.31 s later, as the new time says.
    const next = click(0.5);
    blocks(next);
    expect(peak([next.subarray(1, at(0.3))])).toBe(0);
    expect(peak([next.subarray(at(0.31) - 2, at(0.31) + 2)])).toBeGreaterThan(0.1);
  });

  it("a room made smaller and then larger again does not give back what it held when it was large", () => {
    const chain = createChain(RATE);
    chain.set(fx({ reverb: 1, reverbSize: 1 }));
    const sound = noise(at(0.5));
    chain.process(sound, Float32Array.from(sound));
    chain.set(fx({ reverb: 1, reverbSize: 0 }));
    const small = silence(2);
    chain.process(small, silence(2)); // the small room has died away
    expect(db(rms(small, at(1.9)))).toBeLessThan(-100);
    chain.set(fx({ reverb: 1, reverbSize: 1 }));
    const large = silence(0.5);
    chain.process(large, silence(0.5));
    expect(db(rms(large))).toBeLessThan(-100);
  });
});

describe("the worklet's copy of the echo, the reverb and the width", () => {
  type Node = { port: { onmessage: ((e: { data: FxSettings }) => void) | null }; process(i: Float32Array[][], o: Float32Array[][]): boolean };
  async function processor(): Promise<new (options?: unknown) => Node> {
    const registered: Record<string, new (options?: unknown) => Node> = {};
    const { TARGET } = (await import("../../scripts/make-worklet.mjs")) as { TARGET: string };
    new Function("AudioWorkletProcessor", "registerProcessor", "sampleRate", readFileSync(TARGET, "utf8"))(
      class {
        port = { onmessage: null };
      },
      (name: string, made: new (options?: unknown) => Node) => {
        registered[name] = made;
      },
      RATE,
    );
    return registered["easyedit-clean"];
  }
  // The audio engine's way: 128 samples at a time, the output handed over as silence.
  function run(node: Node, left: Float32Array | null, right: Float32Array | null, count: number): [Float32Array, Float32Array] {
    const out: [Float32Array, Float32Array] = [new Float32Array(count), new Float32Array(count)];
    for (let from = 0; from < count; from += 128) {
      const to = Math.min(count, from + 128);
      const output = [new Float32Array(to - from), new Float32Array(to - from)];
      expect(node.process([left && right ? [left.subarray(from, to), right.subarray(from, to)] : []], [output])).toBe(true);
      out[0].set(output[0], from);
      out[1].set(output[1], from);
    }
    return out;
  }

  it("gives the same sound as the source, sample for sample", async () => {
    const Processor = await processor();
    const settings = fx({ gate: 0.2, treble: 2, echo: 0.6, echoTime: 0.06, reverb: 0.7, reverbSize: 0.6, width: -0.4 });
    const left = noise(12_800, 0.3, 31);
    const right = noise(12_800, 0.3, 37);
    const node = new Processor();
    node.port.onmessage!({ data: settings });
    const out = run(node, left, right, left.length);
    const wanted = through(settings, left, right);
    expect(out[0]).toEqual(wanted[0]);
    expect(out[1]).toEqual(wanted[1]);
  });

  it("rings on when nothing comes in any more: a paused clip's echo and reverb are still heard, as silence fed through would give", async () => {
    const Processor = await processor();
    const settings = fx({ echo: 0.6, echoTime: 0.1, reverb: 0.5 });
    const sound = noise(12_800, 0.3, 41);
    const node = new Processor();
    node.port.onmessage!({ data: settings });
    run(node, sound, sound, sound.length);
    const tail = run(node, null, null, 25_600); // the element has stopped: no input at all
    const whole = through(settings, Float32Array.from([...sound, ...new Float32Array(25_600)]));
    expect(tail[0]).toEqual(whole[0].subarray(12_800));
    expect(rms(tail[0], 0, 9600)).toBeGreaterThan(0.01);
  });

  it("writes nothing for a clip with no echo or reverb when nothing comes in, as before", async () => {
    const Processor = await processor();
    const node = new Processor();
    node.port.onmessage!({ data: fx({ compress: 0.5, bass: 3, width: 1 }) });
    const sound = noise(1280, 0.3, 43);
    run(node, sound, sound, sound.length);
    expect(peak(run(node, null, null, 1280))).toBe(0);
    // And one that was never sent settings.
    expect(peak(run(new Processor(), null, null, 256))).toBe(0);
    // The mix's limiter has nothing to ring.
    expect(peak(run(new Processor({ processorOptions: { mode: "limit" } }), null, null, 256))).toBe(0);
  });
});
