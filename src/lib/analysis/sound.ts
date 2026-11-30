import { measureLoudness } from "@/lib/audio/loudness";
import { peakOf, toDb } from "@/lib/audio/meter";

// How a file's sound runs over time, for an agent that can't hear it: how loud it is in all and second by second,
// where the sound starts and ends, its quiet stretches (pauses, dead air to trim) and its loudest moments (a laugh, a
// cheer, a hit). Pure: the sound comes in as samples.

const BLOCK_SECONDS = 0.25; // for where the sound starts and ends, and its loud moments
const FINE_SECONDS = 0.05; // for its pauses, which are cut to a few frames
const FLOOR_DB = -90; // quieter than this is written as this
const QUIET_MIN_SECONDS = 0.4; // a pause shorter than this is part of speaking: cutting it would clip words
const QUIET_BELOW_DB = 20; // a stretch this far under the file's loudness is quiet (and never louder than QUIET_MAX_DB)
const QUIET_MAX_DB = -30;
const LOUD_ABOVE_DB = 6; // a loud moment is this far over the file's typical level at least
const LOUD_APART_SECONDS = 5;
export const SOUND_LIMITS = { seconds: 3600, quiet: 400, loud: 8 } as const;

export type Stretch = { start: number; end: number };
export type LoudMoment = { t: number; db: number };
export type SoundProfile = {
  loudnessDb: number;
  peakDb: number;
  startsAt: number; // the first moment that isn't silence, in seconds
  endsAt: number; // and the last
  perSecond: number[]; // how loud each whole second is, in dB (whole numbers), the first SOUND_LIMITS.seconds of them
  quiet: Stretch[];
  loud: LoudMoment[];
};

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
const db = (power: number) => Math.max(FLOOR_DB, 10 * Math.log10(power + 1e-12));

// The mean power of each run of `size` samples, the sides averaged.
function powers(sides: readonly Float32Array[], size: number): number[] {
  const length = Math.min(...sides.map((s) => s.length));
  const out: number[] = [];
  for (let at = 0; at < length; at += size) {
    const end = Math.min(length, at + size);
    let sum = 0;
    for (const side of sides) for (let i = at; i < end; i++) sum += side[i] * side[i];
    out.push(sum / ((end - at) * sides.length));
  }
  return out;
}

// The sound's profile. null when it is silence all through, or there is none.
export function soundProfile(sides: readonly Float32Array[], sampleRate: number): SoundProfile | null {
  if (sides.length === 0 || sides[0].length === 0) return null;
  const measured = measureLoudness(sides, sampleRate);
  if (!measured) return null;
  const loudness = measured.loudnessDb;
  let peak = 0;
  for (const side of sides) peak = Math.max(peak, peakOf(side));

  const blockSize = Math.max(1, Math.round(BLOCK_SECONDS * sampleRate));
  const blocks = powers(sides, blockSize).map(db);
  const at = (i: number) => round((i * blockSize) / sampleRate, 2);
  const silence = Math.max(FLOOR_DB + 1, loudness - 40);
  const first = blocks.findIndex((d) => d > silence);
  let last = blocks.length - 1;
  while (last > first && blocks[last] <= silence) last--;
  const seconds = Math.min(...sides.map((s) => s.length)) / sampleRate;

  // Quiet stretches inside the sound (silence before and after it is in startsAt and endsAt), found on short blocks
  // so a pause's edges are within a frame or two.
  const quietDb = Math.min(QUIET_MAX_DB, loudness - QUIET_BELOW_DB);
  const fineSize = Math.max(1, Math.round(FINE_SECONDS * sampleRate));
  const fine = powers(sides, fineSize).map(db);
  const fineAt = (i: number) => round((i * fineSize) / sampleRate, 2);
  const fromFine = first < 0 ? 0 : Math.floor((first * blockSize) / fineSize);
  const toFine = first < 0 ? -1 : Math.min(fine.length - 1, Math.ceil(((last + 1) * blockSize) / fineSize) - 1);
  const quiet: Stretch[] = [];
  let runFrom = -1;
  for (let i = fromFine; i <= toFine + 1; i++) {
    const isQuiet = i <= toFine && fine[i] < quietDb;
    if (isQuiet && runFrom < 0) runFrom = i;
    if (!isQuiet && runFrom >= 0) {
      // A quiet run that reaches the end of the sound is its tail, not a pause.
      if ((i - runFrom) * FINE_SECONDS >= QUIET_MIN_SECONDS - 1e-9 && runFrom > fromFine && i <= toFine) quiet.push({ start: fineAt(runFrom), end: fineAt(i) });
      runFrom = -1;
    }
  }

  const perSecond = powers(sides, Math.max(1, Math.round(sampleRate))).slice(0, SOUND_LIMITS.seconds).map((p) => Math.round(db(p)));

  // Loud moments: the loudest blocks, well over the typical one (the middle of the blocks that aren't silence; the
  // loudness above counts loud blocks the most), a few seconds apart.
  const heard = blocks.filter((d) => d > silence).sort((a, b) => a - b);
  const typical = heard[heard.length >> 1] ?? loudness;
  const order = blocks.map((d, i) => ({ d, i })).sort((a, b) => b.d - a.d);
  const loud: LoudMoment[] = [];
  for (const { d, i } of order) {
    if (loud.length >= SOUND_LIMITS.loud || d < typical + LOUD_ABOVE_DB) break;
    const t = at(i);
    if (loud.every((m) => Math.abs(m.t - t) >= LOUD_APART_SECONDS)) loud.push({ t, db: round(d, 1) });
  }
  loud.sort((a, b) => a.t - b.t);

  return {
    loudnessDb: round(loudness, 1),
    peakDb: round(Math.max(-120, toDb(peak)), 1),
    startsAt: first < 0 ? 0 : at(first),
    endsAt: first < 0 ? round(seconds, 2) : Math.min(round(seconds, 2), at(last + 1)),
    perSecond,
    quiet: quiet.slice(0, SOUND_LIMITS.quiet),
    loud,
  };
}
