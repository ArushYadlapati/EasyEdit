import { createFft } from "./fft";

// Finding the beat of a song: its tempo, where each beat and each bar falls, its loud and quiet parts, and its hardest
// hits. An agent cuts a music video or a montage to these. Pure: the sound comes in as samples, so tests run it on
// made-up drums.
//
// How: the sound is cut into 10 ms steps and, for each, how much new sound arrived (the rise in loudness across the
// pitches, "spectral flux"). The tempo is the spacing at which that rhythm best matches itself, leaning towards 120
// beats a minute when two spacings match about as well. The beats are then the run of moments, about one tempo apart,
// that land on the most new sound (D. Ellis, "Beat Tracking by Dynamic Programming", 2007). Bars start on the beat of
// every four that has the most low sound (the kick). Parts of the song are runs of bars of about the same loudness.

export const STEPS_PER_SECOND = 100;
const LOW_HZ = 150; // up to here is the kick and the bass, for finding the first beat of a bar
const TOP_HZ = 8000; // new sound above this is mostly hiss
const SLOWEST_BPM = 50;
const FASTEST_BPM = 220;
const LEAN_BPM = 120; // the tempo that wins when two tempos fit about as well
const LEAN_OCTAVES = 1; // how strongly: a tempo this many doublings away weighs about 0.6 of one at LEAN_BPM
const TIGHTNESS = 100; // how strongly beats keep to the tempo
export const MIN_CONFIDENCE = 0.12; // below this the sound has no steady beat (speech, ambience)
const BEATS_PER_BAR = 4;
const MIN_SECONDS = 8; // a shorter sound is not looked at for a beat // songs are taken to be in four
export const MUSIC_LIMITS = { beats: 2000, bars: 600, sections: 40, hits: 24 } as const;

export type SongPart = {
  start: number; // seconds
  end: number;
  level: "quiet" | "medium" | "loud";
  energy: number; // 0 the quietest bars of the song, 1 the loudest
  jump: number; // how much louder (or, below 0, quieter) than the part before; 0 for the first
};
export type Hit = { t: number; strength: number }; // strength: 1 the hardest hit in the song
export type MusicFacts = {
  bpm: number;
  confidence: number; // 0 to 1: how steady the beat is
  beats: number[]; // seconds
  barStarts: number[]; // seconds: the first beat of each bar
  parts: SongPart[];
  hits: Hit[];
};

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

// One side of sound from every side: their average.
export function mono(sides: readonly Float32Array[]): Float32Array {
  if (sides.length === 0) return new Float32Array(0);
  if (sides.length === 1) return sides[0];
  const out = new Float32Array(sides[0].length);
  for (const side of sides) for (let i = 0; i < out.length; i++) out[i] += (side[i] ?? 0) / sides.length;
  return out;
}

// How much new sound arrives at each step: across all pitches up to TOP_HZ (`all`), and in the low ones (`low`); and
// how loud each step is, as its RMS (`level`).
// step: how long a step is, in seconds (a whole number of samples, so a little off 1 / STEPS_PER_SECOND).
export function onsets(samples: Float32Array, sampleRate: number): { all: Float32Array; low: Float32Array; level: Float32Array; step: number } {
  const hop = Math.max(1, Math.round(sampleRate / STEPS_PER_SECOND));
  let size = 2;
  while (size < sampleRate * 0.046) size *= 2;
  const steps = Math.max(0, Math.floor(samples.length / hop));
  const fft = createFft(size);
  const window = new Float32Array(size);
  for (let i = 0; i < size; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  const bins = Math.min(size / 2, Math.ceil((TOP_HZ * size) / sampleRate));
  const lowBins = Math.max(2, Math.ceil((LOW_HZ * size) / sampleRate));
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  let before = new Float32Array(bins);
  let now = new Float32Array(bins);
  const all = new Float32Array(steps);
  const low = new Float32Array(steps);
  const level = new Float32Array(steps);
  for (let s = 0; s < steps; s++) {
    const from = s * hop + hop - size; // the window ends at this step, so new sound shows at the step it starts in
    let energy = 0;
    for (let i = 0; i < size; i++) {
      const v = samples[from + i] ?? 0;
      re[i] = v * window[i];
      im[i] = 0;
    }
    for (let i = 0; i < hop; i++) {
      const v = samples[s * hop + i] ?? 0;
      energy += v * v;
    }
    level[s] = Math.sqrt(energy / hop);
    fft(re, im);
    let flux = 0;
    let lowFlux = 0;
    for (let b = 1; b < bins; b++) {
      now[b] = Math.log1p(100 * Math.hypot(re[b], im[b]));
      const rise = now[b] - before[b];
      if (rise > 0) {
        flux += rise;
        if (b < lowBins) lowFlux += rise;
      }
    }
    all[s] = s === 0 ? 0 : flux;
    low[s] = s === 0 ? 0 : lowFlux;
    [before, now] = [now, before];
  }
  return { all, low, level, step: hop / sampleRate };
}

// The onsets with their slow swell taken away (each step less the average of the half second around it, never below
// 0), scaled so they spread by 1. All 0 for silence.
export function sharpen(raw: Float32Array): Float32Array {
  const n = raw.length;
  const out = new Float32Array(n);
  const half = Math.round(STEPS_PER_SECOND / 4);
  let sum = 0;
  let count = 0;
  let lo = 0;
  let hi = -1;
  for (let i = 0; i < n; i++) {
    while (hi < Math.min(n - 1, i + half)) {
      sum += raw[++hi];
      count++;
    }
    while (lo < i - half) {
      sum -= raw[lo++];
      count--;
    }
    out[i] = Math.max(0, raw[i] - sum / count);
  }
  let mean = 0;
  for (const v of out) mean += v / Math.max(1, n);
  let spread = 0;
  for (const v of out) spread += (v - mean) ** 2 / Math.max(1, n);
  const sd = Math.sqrt(spread);
  if (!(sd > 1e-9)) return new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] /= sd;
  return out;
}

// The tempo, as the spacing between beats in steps (with a fraction), and how steady it is (0 to 1). null when the
// sound is too short or silent.
export function findTempo(env: Float32Array): { period: number; confidence: number } | null {
  const n = env.length;
  const shortest = Math.floor((60 * STEPS_PER_SECOND) / FASTEST_BPM);
  const longest = Math.ceil((60 * STEPS_PER_SECOND) / SLOWEST_BPM);
  if (n < longest * 4) return null;
  // Smoothed over a few steps first, so a tempo whose beat falls between steps still matches itself.
  const soft = new Float32Array(n);
  for (let i = 0; i < n; i++) soft[i] = 0.25 * (env[i - 1] ?? 0) + 0.5 * env[i] + 0.25 * (env[i + 1] ?? 0);
  let mean = 0;
  for (const v of soft) mean += v / n;
  const centred = soft.map((v) => v - mean);
  const ac = (lag: number) => {
    let sum = 0;
    for (let i = lag; i < n; i++) sum += centred[i] * centred[i - lag];
    return sum / (n - lag);
  };
  const zero = ac(0);
  if (!(zero > 1e-12)) return null;
  const at = new Float64Array(longest + 2);
  for (let lag = shortest - 1; lag <= longest + 1; lag++) at[lag] = ac(lag) / zero;
  let best = -1;
  let bestScore = -Infinity;
  for (let lag = shortest; lag <= longest; lag++) {
    // A spacing that also matches at double its length is a beat, not an off-beat.
    const fit = at[lag] + 0.5 * (2 * lag <= longest + 1 ? at[2 * lag] : ac(2 * lag) / zero);
    const bpm = (60 * STEPS_PER_SECOND) / lag;
    const lean = Math.exp(-0.5 * (Math.log2(bpm / LEAN_BPM) / LEAN_OCTAVES) ** 2);
    const score = fit * lean;
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  if (best < 0) return null;
  // The peak between steps, from the steps either side of it.
  const [a, b, c] = [at[best - 1], at[best], at[best + 1]];
  const bend = a - 2 * b + c;
  const shift = bend < 0 ? clamp((0.5 * (a - c)) / bend, -0.5, 0.5) : 0;
  return { period: best + shift, confidence: clamp(at[best], 0, 1) };
}

// The steps the beats fall on: the run, about one period apart, that lands on the most new sound.
export function trackBeats(env: Float32Array, period: number): number[] {
  const n = env.length;
  if (n === 0 || !(period > 1)) return [];
  const score = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) {
    let best = -Infinity;
    let from = -1;
    for (let p = Math.max(0, Math.floor(t - 2 * period)); p <= Math.ceil(t - period / 2) && p < t; p++) {
      const v = score[p] - TIGHTNESS * Math.log((t - p) / period) ** 2;
      if (v > best) {
        best = v;
        from = p;
      }
    }
    score[t] = env[t] + (from >= 0 && best > 0 ? best : 0);
    back[t] = from >= 0 && best > 0 ? from : -1;
  }
  let end = Math.max(0, n - Math.ceil(period));
  for (let t = end; t < n; t++) if (score[t] > score[end]) end = t;
  const beats: number[] = [];
  for (let t = end; t >= 0; t = back[t]) beats.push(t);
  return beats.reverse();
}

// The beats that are in the sound: none before its first or after its last sound above `floor`.
function inSound(beats: number[], level: Float32Array, floor: number): number[] {
  let first = 0;
  while (first < level.length && level[first] < floor) first++;
  let last = level.length - 1;
  while (last > first && level[last] < floor) last--;
  const margin = Math.round(STEPS_PER_SECOND * 0.1);
  return beats.filter((b) => b >= first - margin && b <= last + margin);
}

// Which of the first four beats starts the bars: the one whose beats, every fourth, have the most low new sound (a
// snare's crack is high; a kick's thud is low).
export function barPhase(beats: readonly number[], low: Float32Array): number {
  if (beats.length < BEATS_PER_BAR * 2) return 0;
  let best = 0;
  let bestScore = -Infinity;
  for (let phase = 0; phase < BEATS_PER_BAR; phase++) {
    let sum = 0;
    let count = 0;
    for (let i = phase; i < beats.length; i += BEATS_PER_BAR) {
      const b = beats[i];
      // the strongest near the beat: a kick can sit a step either side of where the beat was put
      let near = 0;
      for (let d = -2; d <= 2; d++) near = Math.max(near, low[b + d] ?? 0);
      sum += near;
      count++;
    }
    const mean = sum / Math.max(1, count);
    if (mean > bestScore) {
      bestScore = mean;
      best = phase;
    }
  }
  return best;
}

function percentile(values: readonly number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[clamp(Math.round((sorted.length - 1) * p), 0, sorted.length - 1)] ?? 0;
}

const levelOf = (energy: number): SongPart["level"] => (energy < 0.34 ? "quiet" : energy < 0.67 ? "medium" : "loud");

// The parts of a song: runs of bars of about the same loudness. bars: the step each bar starts on, and the step the
// song's last bar ends on after them. A short song, or one as loud all through, is one part.
export function songParts(barSteps: readonly number[], level: Float32Array, step = 1 / STEPS_PER_SECOND): SongPart[] {
  const seconds = (at: number) => round(at * step, 2);
  const count = barSteps.length - 1;
  if (count < 1) return [];
  const db: number[] = [];
  for (let i = 0; i < count; i++) {
    let sum = 0;
    const [from, to] = [barSteps[i], barSteps[i + 1]];
    for (let s = from; s < to; s++) sum += (level[s] ?? 0) ** 2;
    db.push(10 * Math.log10(sum / Math.max(1, to - from) + 1e-12));
  }
  const lo = percentile(db, 0.1);
  const hi = percentile(db, 0.95);
  const whole = (energy: number): SongPart => ({ start: seconds(barSteps[0]), end: seconds(barSteps[count]), level: levelOf(energy), energy: round(energy, 2), jump: 0 });
  if (hi - lo < 3 || count < 8) return [whole(0.5)];
  const norm = db.map((d) => clamp((d - lo) / (hi - lo), 0, 1));
  const smooth = norm.map((_, i) => {
    const near = norm.slice(Math.max(0, i - 1), i + 2);
    return near.reduce((a, b) => a + b, 0) / near.length;
  });
  const mean = (from: number, to: number) => {
    const part = smooth.slice(Math.max(0, from), Math.min(count, to));
    return part.length === 0 ? 0 : part.reduce((a, b) => a + b, 0) / part.length;
  };
  // A part can start at a bar where the four bars after it are a lot louder or quieter than the four before.
  const change: { bar: number; size: number }[] = [];
  for (let bar = 2; bar <= count - 2; bar++) {
    const size = Math.abs(mean(bar, bar + 4) - mean(bar - 4, bar));
    if (size >= 0.2) change.push({ bar, size });
  }
  // The biggest change in each stretch of four bars wins; parts are four bars or more.
  change.sort((a, b) => b.size - a.size);
  const starts: number[] = [];
  for (const c of change) if (starts.every((s) => Math.abs(s - c.bar) >= 4) && c.bar >= 4 && count - c.bar >= 4) starts.push(c.bar);
  starts.sort((a, b) => a - b);
  const bounds = [0, ...starts, count];
  const parts: SongPart[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const energy = mean(bounds[i], bounds[i + 1]);
    const part = { start: seconds(barSteps[bounds[i]]), end: seconds(barSteps[bounds[i + 1]]), level: levelOf(energy), energy: round(energy, 2), jump: 0 };
    const last = parts[parts.length - 1];
    // Two parts next to each other at the same level are one.
    if (last && last.level === part.level) {
      const a = last.end - last.start;
      const b = part.end - part.start;
      last.energy = round((last.energy * a + part.energy * b) / Math.max(1e-9, a + b), 2);
      last.end = part.end;
    } else parts.push(part);
  }
  for (let i = 1; i < parts.length; i++) parts[i].jump = round(parts[i].energy - parts[i - 1].energy, 2);
  return parts.slice(0, MUSIC_LIMITS.sections);
}

// The hardest hits: the steps with the most new sound, at least half a second apart, strongest first and then put in
// time order.
export function hardestHits(env: Float32Array, step = 1 / STEPS_PER_SECOND, most: number = MUSIC_LIMITS.hits): Hit[] {
  let top = 0;
  for (const v of env) top = Math.max(top, v);
  if (!(top > 0)) return [];
  const peaks: { step: number; v: number }[] = [];
  for (let i = 1; i < env.length - 1; i++) if (env[i] > 0 && env[i] >= env[i - 1] && env[i] > env[i + 1]) peaks.push({ step: i, v: env[i] });
  peaks.sort((a, b) => b.v - a.v);
  const gap = STEPS_PER_SECOND / 2;
  const kept: { step: number; v: number }[] = [];
  for (const p of peaks) {
    if (kept.length >= most) break;
    if (p.v < top * 0.3) break;
    if (kept.every((k) => Math.abs(k.step - p.step) >= gap)) kept.push(p);
  }
  return kept.sort((a, b) => a.step - b.step).map((p) => ({ t: round(p.step * step, 2), strength: round(p.v / top, 2) }));
}

// Each beat moved onto the start of the hit nearest it (within a tenth of a beat): where the new sound first reaches
// half of its peak. The run of beats keeps to the tempo only roughly, and a hit's new sound spreads over a few steps,
// so this is where a cut on the beat looks right.
export function snapBeats(beats: readonly number[], env: Float32Array, period: number): number[] {
  const reach = Math.max(1, Math.round(period * 0.1));
  return beats.map((b, i) => {
    let at = b;
    for (let s = Math.max(0, b - reach); s <= Math.min(env.length - 1, b + reach); s++) if (env[s] > env[at]) at = s;
    if (!(env[at] > 0)) return b;
    let start = at;
    const floor = (beats[i - 1] ?? -Infinity) + 1;
    while (start - 1 >= Math.max(floor, b - reach * 2) && env[start - 1] >= env[at] * 0.5) start--;
    return start;
  });
}

// The tempo the beats keep, in beats a minute: the straight line through their times.
function fittedBpm(steps: readonly number[], step: number): number {
  const n = steps.length;
  const meanI = (n - 1) / 2;
  const meanT = steps.reduce((a, b) => a + b, 0) / n;
  let top = 0;
  let bottom = 0;
  steps.forEach((t, i) => {
    top += (i - meanI) * (t - meanT);
    bottom += (i - meanI) ** 2;
  });
  return 60 / ((top / bottom) * step);
}

// Everything about a song's beat, from its sound. null when it is shorter than MIN_SECONDS, silent, or has no
// steady beat (speech, ambience).
export function musicFacts(sides: readonly Float32Array[], sampleRate: number): MusicFacts | null {
  const samples = mono(sides);
  if (samples.length < sampleRate * MIN_SECONDS) return null;
  const { all, low, level, step } = onsets(samples, sampleRate);
  const env = sharpen(all);
  const tempo = findTempo(env);
  if (!tempo || tempo.confidence < MIN_CONFIDENCE) return null;
  let peak = 0;
  for (const v of level) peak = Math.max(peak, v);
  if (!(peak > 1e-5)) return null;
  const steps = snapBeats(inSound(trackBeats(env, tempo.period), level, peak * 0.01), sharpen(all), tempo.period);
  if (steps.length < BEATS_PER_BAR * 2) return null;
  const phase = barPhase(steps, sharpen(low));
  const barSteps = steps.filter((_, i) => i >= phase && (i - phase) % BEATS_PER_BAR === 0);
  // The last bar ends one bar after it starts, or where the sound does.
  const lastEnd = Math.min(level.length, barSteps[barSteps.length - 1] + Math.round(tempo.period * BEATS_PER_BAR));
  const seconds = (at: number) => round(at * step, 2);
  return {
    bpm: round(fittedBpm(steps, step), 1),
    confidence: round(tempo.confidence, 2),
    beats: steps.slice(0, MUSIC_LIMITS.beats).map(seconds),
    barStarts: barSteps.slice(0, MUSIC_LIMITS.bars).map(seconds),
    parts: songParts([...barSteps, lastEnd], level, step),
    hits: hardestHits(env, step),
  };
}
