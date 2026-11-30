// What a test needs to judge a sound the way an ear would: where its loudness sits in time, and where it sits in
// pitch. Plain sums and one Fourier transform; nothing here is used by the app.

// The power at each pitch of `size` samples (a power of two), from 0 up to half the sample rate: size / 2 + 1 numbers.
export function powerSpectrum(samples: Float32Array, size: number): Float64Array {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  re.set(samples.subarray(0, size));
  // Each sample is moved to where its index, read backward in binary, puts it.
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= size; len <<= 1) {
    const turn = (-2 * Math.PI) / len;
    for (let from = 0; from < size; from += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(turn * k);
        const s = Math.sin(turn * k);
        const a = from + k;
        const b = a + len / 2;
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
  const power = new Float64Array(size / 2 + 1);
  for (let i = 0; i < power.length; i++) power[i] = re[i] * re[i] + im[i] * im[i];
  return power;
}

const FRAME = 4096;

// The power at each pitch of samples [from, to), averaged over overlapping pieces, each faded at its edges.
function averagedSpectrum(samples: Float32Array, from: number, to: number): Float64Array {
  const sum = new Float64Array(FRAME / 2 + 1);
  const piece = new Float32Array(FRAME);
  for (let at = from; at < to; at += FRAME / 2) {
    for (let i = 0; i < FRAME; i++) piece[i] = at + i < to ? (samples[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME)) : 0;
    const power = powerSpectrum(piece, FRAME);
    for (let i = 0; i < sum.length; i++) sum[i] += power[i];
  }
  return sum;
}

// How bright samples [from, to) sound: the pitch, in Hz, that their power balances on. Hiss sits high, rumble low.
export function brightness(samples: Float32Array, sampleRate: number, from = 0, to = samples.length): number {
  const power = averagedSpectrum(samples, from, to);
  let weighted = 0;
  let total = 0;
  for (let i = 1; i < power.length; i++) {
    weighted += ((i * sampleRate) / FRAME) * power[i];
    total += power[i];
  }
  return total === 0 ? 0 : weighted / total;
}

// The share of a whole sound's power that lies below `hz`.
export function shareBelow(samples: Float32Array, sampleRate: number, hz: number): number {
  let size = 1;
  while (size < samples.length) size <<= 1;
  const power = powerSpectrum(samples, size);
  let below = 0;
  let total = 0;
  for (let i = 0; i < power.length; i++) {
    total += power[i];
    if ((i * sampleRate) / size < hz) below += power[i];
  }
  return total === 0 ? 0 : below / total;
}

// The power of both sides together in samples [from, to), cut to what the sound has.
export function energy(sides: readonly Float32Array[], from: number, to: number): number {
  let sum = 0;
  for (const side of sides) for (let i = Math.max(0, Math.round(from)); i < Math.min(side.length, Math.round(to)); i++) sum += side[i] * side[i];
  return sum;
}

// The most power any stretch of `width` samples holds, stepping a millisecond at a time, and where that stretch starts.
export function loudestStretch(sides: readonly Float32Array[], sampleRate: number, width: number): { from: number; energy: number } {
  const step = Math.round(sampleRate / 1000);
  let best = { from: 0, energy: -1 };
  for (let from = 0; from === 0 || from + width <= sides[0].length; from += step) {
    const e = energy(sides, from, from + width);
    if (e > best.energy) best = { from, energy: e };
  }
  return best;
}

// The loudest sample of any side.
export function peak(sides: readonly Float32Array[]): number {
  let most = 0;
  for (const side of sides) for (const x of side) most = Math.max(most, Math.abs(x));
  return most;
}

// A sound as the 16-bit numbers a WAV file holds, both sides one after the other.
export function as16Bit(sides: readonly Float32Array[]): Int16Array {
  const out = new Int16Array(sides.reduce((n, side) => n + side.length, 0));
  let at = 0;
  for (const side of sides) for (const x of side) out[at++] = Math.round(x < 0 ? x * 32768 : x * 32767);
  return out;
}
