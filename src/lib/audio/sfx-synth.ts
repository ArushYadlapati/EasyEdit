import { SFX_SAMPLE_RATE, builtInSound, soundSamples, type SoundId } from "./sfx-catalogue";

// The built-in sounds themselves, made from numbers: noise through moving filters, tones that glide, hits that ring.
// A sound is the same samples every time it is made: its noise comes from whole-number steps of a seed, never from
// chance, and nothing here reads a clock. So the preview, the waveform and the export all hear one sound, and nothing
// has to be stored. Pure.

const RATE = SFX_SAMPLE_RATE;
const TURN = 2 * Math.PI;

// A sound's two sides, the left one first.
export type RenderedSound = { sides: [Float32Array, Float32Array]; sampleRate: number };

// A voice fills the two sides, which arrive silent and as long as the sound is.
type Voice = (left: Float32Array, right: Float32Array) => void;

// ---- The parts every voice is built from.

// A run of noise, each number from −1 to 1, the same run for the same seed.
function noise(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  };
}

// One number from 0 to 1 for a seed and an index: for choices made once (a pitch, a moment), not for sound.
function pick(seed: number, index: number): number {
  const draw = noise(Math.imul(seed, 2654435761) + index);
  draw();
  return (draw() + 1) / 2;
}

type Pass = "low" | "band" | "high";

// A filter whose edge may move from one sample to the next without ringing or blowing up. low keeps what is under
// `hz`, high what is over it, band what is near it (as loud at `hz` as it came in). q: how sharply, 0.7 being plain.
function filter(pass: Pass): (x: number, hz: number, q: number) => number {
  let s1 = 0;
  let s2 = 0;
  let lastHz = -1;
  let g = 0;
  return (x, hz, q) => {
    if (hz !== lastHz) {
      lastHz = hz;
      g = Math.tan((Math.PI * Math.min(Math.max(hz, 10), RATE * 0.45)) / RATE);
    }
    const k = 1 / q;
    const v1 = (s1 + g * (x - s2)) / (1 + g * (g + k));
    const v2 = s2 + g * v1;
    s1 = 2 * v1 - s1;
    s2 = 2 * v2 - s2;
    return pass === "low" ? v2 : pass === "band" ? k * v1 : x - k * v1 - v2;
  };
}

// A sine whose pitch may glide: each call moves on one sample at `hz`.
function sine(turns = 0): (hz: number) => number {
  let phase = turns;
  return (hz) => {
    const out = Math.sin(TURN * phase);
    phase += hz / RATE;
    if (phase >= 1) phase -= 1;
    return out;
  };
}

// A sawtooth, the buzzing wave brass and strings are near to, with its jump rounded off so no false pitches fold
// back in. turns: where in its cycle it starts, so several together do not all jump at once.
function saw(turns = 0): (hz: number) => number {
  let p = turns % 1;
  return (hz) => {
    const dt = hz / RATE;
    p += dt;
    if (p >= 1) p -= 1;
    let v = 2 * p - 1;
    if (p < dt) {
      const t = p / dt;
      v -= t + t - t * t - 1;
    } else if (p > 1 - dt) {
      const t = (p - 1) / dt;
      v -= t * t + t + t + 1;
    }
    return v;
  };
}

// The sound of a room around one side: eight echoes that feed themselves, each losing its top a little every time
// round, then four smears. size: how long it rings, 0 to 1. damp: how fast the top dies, 0 to 1. shift: a few samples
// that make the other side's room a different one, so the tail is wide.
function room(size: number, damp: number, shift: number): (x: number) => number {
  const scale = RATE / 44_100;
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((length) => ({ line: new Float32Array(Math.round((length + shift) * scale)), at: 0, kept: 0 }));
  const smears = [556, 441, 341, 225].map((length) => ({ line: new Float32Array(Math.round((length + shift) * scale)), at: 0 }));
  const feed = 0.7 + 0.28 * size;
  return (x) => {
    let out = 0;
    for (const comb of combs) {
      const back = comb.line[comb.at];
      comb.kept = back * (1 - damp) + comb.kept * damp;
      comb.line[comb.at] = x * 0.015 + comb.kept * feed;
      if (++comb.at === comb.line.length) comb.at = 0;
      out += back;
    }
    for (const smear of smears) {
      const back = smear.line[smear.at];
      smear.line[smear.at] = out + back * 0.5;
      if (++smear.at === smear.line.length) smear.at = 0;
      out = back - out;
    }
    return out;
  };
}

// A smooth way in over `seconds`: 0 at the start, 1 from there on.
const rise = (t: number, seconds: number) => (t >= seconds ? 1 : t <= 0 ? 0 : 0.5 - 0.5 * Math.cos((Math.PI * t) / seconds));
// What is left of a ringing thing `t` seconds after it was struck, when it loses 63% every `seconds`.
const ring = (t: number, seconds: number) => (t < 0 ? 0 : Math.exp(-t / seconds));
// A pitch that glides from one to another: `share` 0 is the first, 1 the second, even steps of pitch between.
const glide = (from: number, to: number, share: number) => from * Math.pow(to / from, share);
// Pressed against a soft ceiling, as an overdriven speaker is: louder in, thicker out.
const drive = (x: number, amount: number) => Math.tanh(x * amount) / Math.tanh(amount);

// Adds a room's tail to both sides, `mix` of it against the sound as it is. Only what is above `floor` Hz goes into
// the room: a low note left to ring in one turns to mud, and grows louder after the hit than the hit was.
function inRoom(left: Float32Array, right: Float32Array, size: number, damp: number, mix: number, floor = 220): void {
  if (mix === 0) return;
  const a = room(size, damp, 0);
  const b = room(size, damp, 23);
  const above = filter("high");
  for (let i = 0; i < left.length; i++) {
    const send = above((left[i] + right[i]) / 2, floor, 0.7);
    left[i] += mix * a(send) * 6;
    right[i] += mix * b(send) * 6;
  }
}

// ---- The voices.

// Something passing by: noise through a band that climbs to the pass and drops after it, swelling and falling away.
// from, top, to: the band's pitch at the start, the pass and the end. up, down: how late it swells and how soon it
// falls (higher is later and sooner). rumble: how much low noise travels with it.
function whoosh(o: { seed: number; anchor: number; from: number; top: number; to: number; q: number; up: number; down: number; rumble?: number }): Voice {
  return (left, right) => {
    const n = left.length;
    const at = o.anchor * RATE;
    const middle = noise(o.seed);
    const side = noise(o.seed + 1);
    const bandL = filter("band");
    const bandR = filter("band");
    const airL = filter("band");
    const airR = filter("band");
    const lowL = filter("low");
    const lowR = filter("low");
    for (let i = 0; i < n; i++) {
      const before = i < at;
      const share = before ? i / at : (i - at) / (n - at); // of the way in, then of the way out
      const loud = before ? Math.pow(share, o.up) : Math.pow(1 - share, o.down);
      const hz = before ? glide(o.from, o.top, Math.pow(share, 1.4)) : glide(o.top, o.to, Math.pow(share, 0.6));
      const m = middle();
      const s = side();
      const l = 0.75 * m + 0.5 * s;
      const r = 0.75 * m - 0.5 * s;
      const rumble = o.rumble ?? 0;
      left[i] = loud * (bandL(l, hz, o.q) + 0.35 * airL(l, hz * 2.6, o.q * 1.5) + rumble * lowL(l, hz * 0.4, 0.8));
      right[i] = loud * (bandR(r, hz * 1.04, o.q) + 0.35 * airR(r, hz * 2.5, o.q * 1.5) + rumble * lowR(r, hz * 0.4, 0.8));
    }
  };
}

// One pitch of a struck thing that rings at several at once, none a simple multiple of the lowest: metal, glass, a
// bell. lean: −1 all left to 1 all right.
type Overtone = { hz: number; level: number; seconds: number; lean: number };

// A hit: a low thump whose pitch falls as a drum's does, a burst of body under it, a crack on top, any ringing
// overtones, pressed together and left in a room. Everything starts `at` seconds in. Its first instant stands a
// little over what follows, so the hit is where it starts and nowhere later.
function hit(o: {
  seed: number;
  at?: number;
  thump: { from: number; to: number; fall: number; seconds: number; level: number };
  body: { hz: number; seconds: number; level: number };
  crack: { hz: number; q: number; seconds: number; level: number };
  overtones?: Overtone[];
  press: number;
  room: { size: number; damp: number; mix: number };
}): Voice {
  return (left, right) => {
    const start = Math.round((o.at ?? 0) * RATE);
    const n = left.length;
    const dry = new Float32Array(n);
    const thump = sine();
    const grit = noise(o.seed);
    const body = filter("low");
    const crack = filter("band");
    for (let i = start; i < n; i++) {
      const t = (i - start) / RATE;
      const g = grit();
      let x = o.thump.level * thump(o.thump.to + (o.thump.from - o.thump.to) * ring(t, o.thump.fall)) * ring(t, o.thump.seconds);
      x += o.body.level * body(g, o.body.hz, 0.7) * ring(t, o.body.seconds) * 3;
      x += o.crack.level * crack(g, o.crack.hz, o.crack.q) * ring(t, o.crack.seconds) * 2;
      dry[i] = drive(x * rise(t, 0.002), o.press) * (1 + 0.6 * ring(t, 0.025));
    }
    const wide = noise(o.seed + 7);
    const widen = filter("high");
    for (let i = start; i < n; i++) {
      const t = (i - start) / RATE;
      // The crack's top is a little different on each side; the low end stays in the middle.
      const air = 0.12 * o.crack.level * widen(wide(), 2500, 0.7) * ring(t, o.crack.seconds * 2) * rise(t, 0.002);
      left[i] += dry[i] + air;
      right[i] += dry[i] - air;
    }
    for (const p of o.overtones ?? []) {
      const tone = sine(0.25); // from its crest, so it speaks at once
      for (let i = start; i < n; i++) {
        const t = (i - start) / RATE;
        const x = p.level * tone(p.hz) * ring(t, p.seconds) * rise(t, 0.002);
        left[i] += x * (1 - p.lean) * 0.5;
        right[i] += x * (1 + p.lean) * 0.5;
      }
    }
    inRoom(left, right, o.room.size, o.room.damp, o.room.mix);
  };
}

// A low note with nothing above it: struck, then left to fall in pitch and die. accent: how much louder its first
// instant is, which is what makes it a hit and not a hum.
function low(o: { seed: number; from: number; to: number; fall: number; seconds: number; accent: number; knock: number; rumble: number; press: number }): Voice {
  return (left, right) => {
    const tone = sine(0.25); // from its crest, so the first instant is the fullest
    const knock = sine();
    const grit = noise(o.seed);
    const under = filter("low");
    const under2 = filter("low");
    for (let i = 0; i < left.length; i++) {
      const t = i / RATE;
      const loud = rise(t, 0.004) * (1 + o.accent * ring(t, 0.05)) * ring(t, o.seconds);
      let x = tone(o.to + (o.from - o.to) * ring(t, o.fall)) * loud;
      x += o.knock * knock(o.from * 1.5) * ring(t, 0.03) * rise(t, 0.004);
      x += o.rumble * under2(under(grit(), 90, 0.7), 90, 0.7) * 4 * loud;
      // The same on both sides: a low note belongs in the middle, where one speaker plays it as strongly as two.
      const out = drive(x / (1 + o.accent), o.press);
      left[i] = out;
      right[i] = out;
    }
  };
}

// A build towards a cut: noise through a band that climbs, growing louder all the way to the anchor, then let go at
// once. from, to: the band's pitch at the start and the top. grow: how late the loudness comes. shake: a tremble
// that quickens towards the top, 0 for none. tone: a pitched voice that glides up with it.
function riser(o: { seed: number; anchor: number; from: number; to: number; grow: number; shake: number; tone?: { from: number; to: number; level: number } }): Voice {
  return (left, right) => {
    const n = left.length;
    const at = o.anchor * RATE;
    const middle = noise(o.seed);
    const side = noise(o.seed + 1);
    const bandL = filter("band");
    const bandR = filter("band");
    const airL = filter("high");
    const airR = filter("high");
    // The pitched voices are a breath apart, so they drift in and out of step. Each starts where it must to arrive
    // at the anchor in step with the rest: the top is then the fullest moment, not wherever the drift happened to be.
    const TUNING = [1, 1.006, 0.994, 2.003];
    let turns = 0;
    if (o.tone) for (let i = 0; i < at; i++) turns += glide(o.tone.from, o.tone.to, i / at) / RATE;
    const voices = o.tone ? TUNING.map((tuning) => saw(1 - ((turns * tuning) % 1))) : [];
    const openL = filter("low");
    const openR = filter("low");
    const shake = sine();
    for (let i = 0; i < n; i++) {
      const share = Math.min(1, i / at);
      // It grows all the way and surges over its last twentieth. Past the anchor it is let go over what is left,
      // which is a twentieth of a second or so.
      const loud = i < at ? (Math.pow(share, o.grow) * (1 + 0.5 * Math.pow(share, 30))) / 1.5 : 0.5 + 0.5 * Math.cos((Math.PI * (i - at)) / (n - at));
      const hz = glide(o.from, o.to, Math.pow(share, 1.2));
      // The tremble quickens as it climbs and lets go over the last fifth of a second, so the top is whole.
      const tremble = 1 - o.shake * share * (1 - rise(i / RATE - (o.anchor - 0.25), 0.2)) * (0.5 + 0.5 * shake(glide(3, 18, share)));
      const m = middle();
      const s = side();
      const l = 0.75 * m + 0.5 * s;
      const r = 0.75 * m - 0.5 * s;
      const q = 1 + 2 * share;
      let outL = bandL(l, hz, q) + 0.3 * share * airL(l, hz * 1.5, 0.7);
      let outR = bandR(r, hz * 1.03, q) + 0.3 * share * airR(r, hz * 1.5, 0.7);
      if (o.tone) {
        const note = glide(o.tone.from, o.tone.to, share);
        const a = voices[0](note * TUNING[0]) + 0.5 * voices[3](note * TUNING[3]);
        const b = voices[1](note * TUNING[1]);
        const c = voices[2](note * TUNING[2]);
        const open = glide(500, 9000, share);
        outL = 0.25 * outL + o.tone.level * openL(a + 1.2 * b + 0.4 * c, open, 1.4);
        outR = 0.25 * outR + o.tone.level * openR(a + 0.4 * b + 1.2 * c, open, 1.4);
      }
      left[i] = outL * loud * tremble;
      right[i] = outR * loud * tremble;
    }
  };
}

// A ringing crash played backward: it grows out of nothing, brighter and brighter, and stops dead at its top.
// lead: the seconds of the crash, from its strike, that are left off: the strike itself and the moment the room takes
// to answer it. What is played backward then ends at the room's fullest.
function reverseSwell(o: { seed: number; lead: number }): Voice {
  return (left, right) => {
    const skip = Math.round(o.lead * RATE);
    const n = left.length + skip;
    const fl = new Float32Array(n);
    const fr = new Float32Array(n);
    const grit = noise(o.seed);
    const top = filter("high");
    const tones = [0, 1, 2, 3, 4, 5].map((k) => ({ wave: sine(pick(o.seed, k)), hz: 900 + 5200 * pick(o.seed, 10 + k), lean: 2 * pick(o.seed, 20 + k) - 1 }));
    // Forward, it is a bright strike that rings in a large room.
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      const strike = rise(t, 0.012) * ring(t, 0.05);
      const hiss = top(grit(), 2500, 0.7) * strike;
      let l = hiss;
      let r = hiss;
      for (const tone of tones) {
        const x = 0.1 * tone.wave(tone.hz) * rise(t, 0.012) * ring(t, 0.12);
        l += x * (1 - tone.lean) * 0.5;
        r += x * (1 + tone.lean) * 0.5;
      }
      fl[i] = l;
      fr[i] = r;
    }
    inRoom(fl, fr, 0.93, 0.35, 2.8);
    for (let i = 0; i < left.length; i++) {
      left[i] = fl[n - 1 - i];
      right[i] = fr[n - 1 - i];
    }
  };
}

// A horn blast: several buzzing voices on one low note and its octave, a breath apart in pitch, opened up fast and
// pressed hard, then held and let ring. root: the note. open: how bright the blast is at its fullest, in Hz.
function horn(o: { seed: number; root: number; open: number; hold: number; press: number }): Voice {
  return (left, right) => {
    const n = left.length;
    // Every voice starts its cycle together, so the blast speaks as one before the voices drift apart.
    const voices = [saw(), saw(), saw(), saw(), saw()];
    const under = sine();
    const grit = noise(o.seed);
    const breath = filter("band");
    const openL = filter("low");
    const openR = filter("low");
    for (let i = 0; i < n; i++) {
      const t = i / RATE;
      // It scoops up into the note, as a player's lips do.
      const hz = o.root * (1 - 0.03 * ring(t, 0.04));
      const open = o.open * (0.3 + 0.7 * rise(t, 0.05)) * (0.4 + 0.6 * ring(t, 0.9));
      const mid = voices[0](hz) + 0.7 * voices[3](hz * 2.004) + 0.35 * voices[4](hz * 1.498) + 0.9 * under(hz);
      const air = 0.3 * breath(grit(), 1400, 0.8);
      const l = openL(mid + 0.9 * voices[1](hz * 1.007) + air, open, 1.1);
      const r = openR(mid + 0.9 * voices[2](hz * 0.993) - air, open, 1.1);
      // Pressed first, then shaped: the first instant stands over the rest, which holds, eases and is let ring out.
      const loud = (1 + 0.6 * ring(t, 0.07)) * (0.72 + 0.28 * ring(t, 0.5)) * (t < o.hold ? 1 : ring(t - o.hold, 0.45));
      left[i] = drive(0.45 * l * rise(t, 0.03), o.press) * loud;
      right[i] = drive(0.45 * r * rise(t, 0.03), o.press) * loud;
    }
    inRoom(left, right, 0.86, 0.45, 0.12);
  };
}

// One tick of a clock: a tiny knock of wood and a short high ring. level: how loud. tone: how high, 1 as made.
function tickAt(left: Float32Array, right: Float32Array, at: number, seed: number, level: number, tone: number): void {
  const start = Math.round(at * RATE);
  const grit = noise(seed);
  const knock = filter("band");
  const high = sine(0.25);
  const higher = sine(0.25);
  const end = Math.min(left.length, start + Math.round(0.08 * RATE));
  for (let i = start; i < end; i++) {
    const t = (i - start) / RATE;
    const g = grit();
    const x = level * rise(t, 0.0015) * (1.6 * knock(g, 3300 * tone, 4) * ring(t, 0.004) + 0.6 * high(2050 * tone) * ring(t, 0.009) + 0.3 * higher(5200 * tone) * ring(t, 0.003));
    // The knock sits a touch to one side, as a clock on a shelf does.
    left[i] += x * (1 + 0.15 * g * ring(t, 0.004));
    right[i] += x * (1 - 0.15 * g * ring(t, 0.004));
  }
}

const tick: Voice = (left, right) => tickAt(left, right, 0, 41, 1, 1);

// Tick, tock, eight times, half a second apart: the tock a little lower, the first tick a little the loudest.
const clock: Voice = (left, right) => {
  for (let k = 0; k < 8; k++) tickAt(left, right, k * 0.5, 41 + (k % 2), k === 0 ? 1 : 0.88, k % 2 === 0 ? 1 : 0.74);
  inRoom(left, right, 0.3, 0.5, 0.05);
};

// A heart: two beats, each a thump and a softer, higher one a third of a second after it.
const heartbeat: Voice = (left, right) => {
  const thumps = [
    { at: 0, level: 1, from: 95, to: 55 },
    { at: 0.3, level: 0.6, from: 115, to: 68 },
    { at: 0.95, level: 0.9, from: 95, to: 55 },
    { at: 1.25, level: 0.54, from: 115, to: 68 },
  ];
  for (const [k, thump] of thumps.entries()) {
    const start = Math.round(thump.at * RATE);
    const tone = sine();
    const grit = noise(90 + k);
    const flesh = filter("low");
    for (let i = start; i < Math.min(left.length, start + Math.round(0.6 * RATE)); i++) {
      const t = (i - start) / RATE;
      const x = thump.level * rise(t, 0.006) * (tone(thump.to + (thump.from - thump.to) * ring(t, 0.03)) * ring(t, 0.075) + 1.2 * flesh(grit(), 160, 0.7) * ring(t, 0.035));
      const out = drive(x, 2) * 0.9;
      // The chest moves a little: each thump leans a hair to one side.
      left[i] += out * (k % 2 === 0 ? 1.06 : 0.94);
      right[i] += out * (k % 2 === 0 ? 0.94 : 1.06);
    }
  }
};

// A low synthesiser note struck four times, half a second apart, each opening bright and closing as it dies.
const pulse: Voice = (left, right) => {
  for (let k = 0; k < 4; k++) {
    const start = Math.round(k * 0.5 * RATE);
    const voices = [saw(0), saw(0.4), saw(0.8)];
    const openL = filter("low");
    const openR = filter("low");
    const level = k === 0 ? 1 : 0.86;
    for (let i = start; i < Math.min(left.length, start + Math.round(0.5 * RATE)); i++) {
      const t = (i - start) / RATE;
      const loud = level * rise(t, 0.004) * ring(t, 0.09) * (1 - rise(t - 0.3, 0.1));
      const open = 180 + 2200 * ring(t, 0.05);
      const mid = voices[0](55);
      left[i] += openL(mid + 0.8 * voices[1](55.4), open, 2) * loud;
      right[i] += openR(mid + 0.8 * voices[2](54.6), open, 2) * loud;
    }
  }
};

// A machine failing: short bursts of buzz and crushed noise with dead gaps between them, each one cut off square.
// The first piece is always sound, and the loudest.
function glitch(o: { seed: number }): Voice {
  return (left, right) => {
    const n = left.length;
    const edge = Math.round(0.0006 * RATE);
    const span = n - Math.round(0.02 * RATE); // the last fiftieth of a second stays empty
    let at = 0;
    for (let k = 0; at < span; k++) {
      const draw = (j: number) => pick(o.seed, k * 8 + j);
      // After the first piece, about a quarter of the pieces are gaps.
      const kind = k === 0 ? 0 : Math.floor(draw(1) * 4);
      const length = Math.min(span - at, Math.round((k === 0 ? 0.045 : kind === 3 ? 0.008 + 0.03 * draw(0) : 0.01 + 0.04 * draw(0)) * RATE));
      const level = k === 0 ? 1 : 0.35 + 0.4 * draw(2);
      const lean = k === 0 ? 0 : 1.6 * draw(3) - 0.8;
      const hz = [110, 220, 330, 440, 880, 1320, 1760][Math.floor(draw(4) * 7)];
      const hold = 6 + Math.floor(draw(5) * 40); // samples each crushed value is held for
      const grit = noise(o.seed + 100 + k);
      let held = 0;
      for (let i = 0; i < length; i++) {
        let x = 0;
        if (kind === 0) x = 0.6 * ((((i * hz) / RATE) % 1 < 0.5 ? 1 : -1) + 0.6 * (i % hold === 0 ? (held = grit()) : held));
        else if (kind === 1) x = ((i * hz) / RATE) % 1 < 0.5 ? 0.7 : -0.7;
        else if (kind === 2) x = i % hold === 0 ? (held = grit()) : held;
        // kind 3 is a gap
        const shut = Math.min(1, i / edge, (length - 1 - i) / edge);
        // Crushed to a few steps, the way a broken converter does it.
        x = (Math.round(x * 12) / 12) * level * shut;
        left[at + i] = x * (1 - lean * 0.5);
        right[at + i] = x * (1 + lean * 0.5);
      }
      at += length;
    }
  };
}

// A sparkle: a strike of many high bells at once, a scatter of smaller ones after it, and a long bright room.
const shimmer: Voice = (left, right) => {
  const n = left.length;
  const bells: { at: number; hz: number; level: number; seconds: number; lean: number }[] = [];
  for (let k = 0; k < 12; k++) bells.push({ at: 0, hz: 2400 + 6800 * pick(77, k), level: 1 / (1 + k * 0.4), seconds: 0.12 + 0.5 * pick(77, 20 + k), lean: 1.6 * pick(77, 40 + k) - 0.8 });
  for (let k = 0; k < 18; k++) {
    const at = 0.06 + 1.5 * pick(78, k);
    bells.push({ at, hz: 3000 + 7500 * pick(78, 20 + k), level: 0.14 * (1 - at / 1.8), seconds: 0.03 + 0.1 * pick(78, 40 + k), lean: 1.8 * pick(78, 60 + k) - 0.9 });
  }
  for (const bell of bells) {
    const start = Math.round(bell.at * RATE);
    const tone = sine(0.25);
    for (let i = start; i < Math.min(n, start + Math.round(bell.seconds * 7 * RATE)); i++) {
      const t = (i - start) / RATE;
      const x = bell.level * tone(bell.hz) * ring(t, bell.seconds) * rise(t, 0.002);
      left[i] += x * (1 - bell.lean) * 0.5;
      right[i] += x * (1 + bell.lean) * 0.5;
    }
  }
  inRoom(left, right, 0.9, 0.12, 0.3);
};

// A held low sound for under a scene: buzzing voices on one deep note, a breath apart, behind a filter that slowly
// opens and closes, over a bed of rumble. It fades in and out and has no hit.
const droneDark: Voice = (left, right) => {
  const n = left.length;
  const voices = [saw(0), saw(0.29), saw(0.61), saw(0.83)];
  const under = sine();
  const grit = noise(55);
  const bed = filter("low");
  const openL = filter("low");
  const openR = filter("low");
  const slow = sine(0.15);
  const slower = sine(0.6);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const loud = rise(t, 2) * (1 - rise(t - (n / RATE - 2.6), 2.5));
    const open = 420 + 150 * slow(0.21) + 60 * slower(0.13);
    const mid = voices[0](55) + 0.9 * voices[3](110.2) + 0.7 * under(55) + 2.5 * bed(grit(), 140, 0.7);
    left[i] = openL(mid + 0.9 * voices[1](55.25), open, 1.2) * loud;
    right[i] = openR(mid + 0.9 * voices[2](54.78), open, 1.2) * loud;
  }
  inRoom(left, right, 0.9, 0.6, 0.2);
};

// A held sound that will not settle: notes a step apart rubbing against each other, a thin high line over them and
// air that trembles. It fades in and out and has no hit.
const droneTense: Voice = (left, right) => {
  const n = left.length;
  const notes = [
    { hz: 196, level: 1, lean: -0.5 },
    { hz: 207.65, level: 0.55, lean: 0.5 },
    { hz: 293.66, level: 0.5, lean: 0.3 },
    { hz: 311.13, level: 0.3, lean: -0.3 },
    { hz: 98, level: 0.35, lean: 0 },
  ].map((note, k) => ({ ...note, wave: sine(pick(31, k)), drift: sine(pick(31, 10 + k)) }));
  const thin = sine();
  const waver = sine();
  const grit = noise(32);
  const side = noise(33);
  const airL = filter("band");
  const airR = filter("band");
  const tremble = sine();
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const loud = rise(t, 1.8) * (1 - rise(t - (n / RATE - 2.2), 2.1));
    let l = 0;
    let r = 0;
    for (const note of notes) {
      // Each note wanders a few hundredths of a step, so the rub between them never repeats exactly.
      const x = note.level * note.wave(note.hz * (1 + 0.002 * note.drift(0.11 + 0.03 * note.lean)));
      l += x * (1 - note.lean) * 0.5;
      r += x * (1 + note.lean) * 0.5;
    }
    const high = 0.2 * thin(1568 * (1 + 0.004 * waver(4.7)));
    const shiver = 0.6 + 0.4 * tremble(6.3);
    const g = grit();
    const s = side();
    left[i] = (l + high + 0.8 * shiver * airL(0.75 * g + 0.5 * s, 4200, 2)) * loud;
    right[i] = (r + high + 0.8 * shiver * airR(0.75 * g - 0.5 * s, 4300, 2)) * loud;
  }
  inRoom(left, right, 0.88, 0.3, 0.25);
};

// A short swell into a hard, brassy hit: the sound a trailer puts on a title.
const stinger: Voice = (left, right) => {
  const n = left.length;
  const at = 0.3;
  // The swell: a third of a second of rising noise, let go just as the hit lands.
  const middle = noise(61);
  const side = noise(62);
  const bandL = filter("band");
  const bandR = filter("band");
  for (let i = 0; i < Math.round((at + 0.02) * RATE); i++) {
    const t = i / RATE;
    const share = Math.min(1, t / at);
    const loud = 1.5 * Math.pow(share, 2) * (1 - rise(t - at, 0.02));
    const hz = glide(700, 5200, share);
    const m = middle();
    const s = side();
    left[i] = loud * bandL(0.75 * m + 0.5 * s, hz, 1.5);
    right[i] = loud * bandR(0.75 * m - 0.5 * s, hz * 1.04, 1.5);
  }
  const body = new Float32Array(n);
  const bodyR = new Float32Array(n);
  hit({
    seed: 63,
    at,
    thump: { from: 170, to: 52, fall: 0.03, seconds: 0.22, level: 1 },
    body: { hz: 700, seconds: 0.1, level: 0.4 },
    crack: { hz: 3800, q: 0.8, seconds: 0.03, level: 0.6 },
    press: 2,
    room: { size: 0, damp: 0, mix: 0 },
  })(body, bodyR);
  // The brass: a dark chord that opens bright and closes over half a second.
  const start = Math.round(at * RATE);
  // Every note starts its cycle together, so the chord speaks as one with the hit.
  const chord = [110, 130.81, 164.81, 220.4, 55].map((hz, k) => ({ hz, wave: saw(), lean: [0, -0.7, 0.7, 0.3, 0][k], level: [1, 0.7, 0.7, 0.5, 0.9][k] }));
  const openL = filter("low");
  const openR = filter("low");
  for (let i = start; i < n; i++) {
    const t = (i - start) / RATE;
    let l = 0;
    let r = 0;
    for (const note of chord) {
      const x = note.level * note.wave(note.hz);
      l += x * (1 - note.lean) * 0.5;
      r += x * (1 + note.lean) * 0.5;
    }
    const open = 500 + 5500 * ring(t, 0.18);
    const loud = rise(t, 0.004) * ring(t, 0.42);
    left[i] += 1.1 * body[i] + drive(0.7 * openL(l, open, 1.2) * loud, 2.2);
    right[i] += 1.1 * bodyR[i] + drive(0.7 * openR(r, open, 1.2) * loud, 2.2);
  }
  inRoom(left, right, 0.84, 0.35, 0.16);
};

// The pitches of three struck bars of different lengths: none is a simple multiple of another, which is what says
// metal. The higher a pitch, the sooner it dies, so the clang closes down to a low ring.
function metalOvertones(): Overtone[] {
  const bar = [1, 2.756, 5.404, 8.933, 13.345];
  const overtones: Overtone[] = [];
  for (const [k, ratio] of bar.entries()) {
    overtones.push({ hz: 311 * ratio, level: 0.8 / (1 + k * 0.5), seconds: 0.5 / Math.pow(ratio, 0.6), lean: k % 2 === 0 ? -0.5 : 0.5 });
    overtones.push({ hz: 437 * ratio * 1.003, level: 0.55 / (1 + k * 0.5), seconds: 0.42 / Math.pow(ratio, 0.6), lean: k % 2 === 0 ? 0.6 : -0.6 });
    overtones.push({ hz: 587 * ratio * 0.996, level: 0.45 / (1 + k * 0.5), seconds: 0.34 / Math.pow(ratio, 0.6), lean: k % 2 === 0 ? 0.2 : -0.2 });
  }
  return overtones;
}

// A sound that hits at once waits this long first, in silence. The export eases every clip in over its first 4 ms, so
// a hit on the very first sample would lose its edge there; after the wait it is whole.
const LEAD_SECONDS = 0.005;

// level: how loud the sound's loudest sample is, 1 being full scale. They are set against each other, so a tick is
// quiet beside an impact and a drone sits under both, and all are under the mix's ceiling. out: how long the way
// out at the very end is, in seconds, on top of the sound's own dying away. struck: it hits at once, so it waits
// LEAD_SECONDS before it starts.
const VOICES: Record<SoundId, { voice: Voice; level: number; out: number; struck?: boolean }> = {
  "sfx:whoosh-short": { voice: whoosh({ seed: 11, anchor: 0.26, from: 320, top: 2600, to: 520, q: 1.3, up: 2.4, down: 1.9 }), level: 0.7, out: 0.02 },
  "sfx:whoosh-long": { voice: whoosh({ seed: 12, anchor: 0.75, from: 220, top: 2100, to: 320, q: 1.2, up: 3, down: 2.1 }), level: 0.7, out: 0.03 },
  "sfx:whoosh-deep": { voice: whoosh({ seed: 13, anchor: 0.5, from: 90, top: 640, to: 120, q: 1, up: 2.5, down: 1.7, rumble: 0.9 }), level: 0.78, out: 0.03 },
  "sfx:swish": { voice: whoosh({ seed: 14, anchor: 0.11, from: 1800, top: 7200, to: 2600, q: 2.2, up: 2, down: 1.6 }), level: 0.5, out: 0.01 },
  "sfx:impact-hard": {
    voice: hit({
      seed: 21,
      thump: { from: 210, to: 72, fall: 0.03, seconds: 0.12, level: 1 },
      body: { hz: 1100, seconds: 0.08, level: 1.6 },
      crack: { hz: 3200, q: 0.8, seconds: 0.022, level: 1.8 },
      press: 2.2,
      room: { size: 0.7, damp: 0.4, mix: 0.2 },
    }),
    level: 0.85,
    out: 0.15,
    struck: true,
  },
  "sfx:impact-deep": {
    voice: hit({
      seed: 22,
      thump: { from: 100, to: 40, fall: 0.07, seconds: 0.7, level: 1 },
      body: { hz: 320, seconds: 0.3, level: 0.5 },
      crack: { hz: 1500, q: 0.7, seconds: 0.035, level: 0.3 },
      press: 1.8,
      room: { size: 0.9, damp: 0.5, mix: 0.35 },
    }),
    level: 0.86,
    out: 0.3,
    struck: true,
  },
  "sfx:impact-metal": {
    voice: hit({
      seed: 23,
      thump: { from: 150, to: 62, fall: 0.03, seconds: 0.1, level: 0.2 },
      body: { hz: 1200, seconds: 0.06, level: 0.25 },
      crack: { hz: 5200, q: 1, seconds: 0.03, level: 0.7 },
      overtones: metalOvertones(),
      press: 1.6,
      room: { size: 0.84, damp: 0.22, mix: 0.25 },
    }),
    level: 0.82,
    out: 0.25,
    struck: true,
  },
  "sfx:boom": { voice: low({ seed: 24, from: 72, to: 31, fall: 0.11, seconds: 0.7, accent: 0.7, knock: 0.5, rumble: 0.3, press: 2.4 }), level: 0.86, out: 0.4, struck: true },
  "sfx:sub-drop": { voice: low({ seed: 25, from: 112, to: 30, fall: 0.42, seconds: 0.75, accent: 0.5, knock: 0, rumble: 0, press: 1.6 }), level: 0.84, out: 0.3, struck: true },
  "sfx:stinger": { voice: stinger, level: 0.85, out: 0.2 },
  "sfx:riser-short": { voice: riser({ seed: 31, anchor: 1.44, from: 260, to: 6500, grow: 2.2, shake: 0 }), level: 0.78, out: 0.004 },
  "sfx:riser-long": { voice: riser({ seed: 32, anchor: 3.94, from: 150, to: 9000, grow: 2.6, shake: 0.45 }), level: 0.8, out: 0.004 },
  "sfx:riser-tonal": { voice: riser({ seed: 33, anchor: 2.94, from: 300, to: 7000, grow: 2, shake: 0, tone: { from: 110, to: 440, level: 0.5 } }), level: 0.78, out: 0.004 },
  "sfx:reverse-swell": { voice: reverseSwell({ seed: 34, lead: 0.06 }), level: 0.75, out: 0.03 },
  "sfx:braam-high": { voice: horn({ seed: 41, root: 98, open: 3400, hold: 1.1, press: 3 }), level: 0.84, out: 0.25, struck: true },
  "sfx:braam-low": { voice: horn({ seed: 42, root: 49, open: 1700, hold: 1.4, press: 3.4 }), level: 0.86, out: 0.3, struck: true },
  "sfx:heartbeat": { voice: heartbeat, level: 0.8, out: 0.1, struck: true },
  "sfx:pulse": { voice: pulse, level: 0.7, out: 0.05, struck: true },
  "sfx:clock": { voice: clock, level: 0.5, out: 0.1, struck: true },
  "sfx:drone-dark": { voice: droneDark, level: 0.42, out: 0.2 },
  "sfx:drone-tense": { voice: droneTense, level: 0.38, out: 0.2 },
  "sfx:tick": { voice: tick, level: 0.5, out: 0.01, struck: true },
  "sfx:glitch-short": { voice: glitch({ seed: 51 }), level: 0.42, out: 0.004, struck: true },
  "sfx:glitch-long": { voice: glitch({ seed: 52 }), level: 0.42, out: 0.004, struck: true },
  "sfx:shimmer": { voice: shimmer, level: 0.5, out: 0.4, struck: true },
};

const IN_SECONDS = 0.001; // every sound comes in over a millisecond, from exactly nothing

// The last touches: a millisecond in and a way out, both ending on exactly nothing, and the loudest sample put at
// the sound's level.
function finish(left: Float32Array, right: Float32Array, level: number, out: number): void {
  const n = left.length;
  const lead = Math.min(n, Math.round(IN_SECONDS * RATE));
  const tail = Math.min(n, Math.max(2, Math.round(out * RATE)));
  let most = 0;
  for (let i = 0; i < n; i++) {
    let gain = 1;
    if (i < lead) gain *= 0.5 - 0.5 * Math.cos((Math.PI * i) / lead);
    if (i >= n - tail) gain *= 0.5 + 0.5 * Math.cos((Math.PI * (i - (n - tail) + 1)) / tail);
    // A sample that is not a number would break everything after it, so it is silence.
    left[i] = left[i] === left[i] ? left[i] * gain : 0;
    right[i] = right[i] === right[i] ? right[i] * gain : 0;
    most = Math.max(most, Math.abs(left[i]), Math.abs(right[i]));
  }
  if (most === 0) return;
  const scale = level / most;
  for (let i = 0; i < n; i++) {
    left[i] *= scale;
    right[i] *= scale;
  }
}

// The built-in sound with this id as samples, or null when the kit has none. A few hundredths of a second of work
// for the longest of them, so whoever asks keeps what it gets.
export function renderSound(id: string): RenderedSound | null {
  const sound = builtInSound(id);
  if (!sound) return null;
  const length = soundSamples(sound);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const { voice, level, out, struck } = VOICES[sound.id];
  const lead = struck ? Math.round(LEAD_SECONDS * RATE) : 0;
  voice(left.subarray(lead), right.subarray(lead));
  finish(left, right, level, out);
  return { sides: [left, right], sampleRate: RATE };
}
