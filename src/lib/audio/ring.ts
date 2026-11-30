import { echoSeconds, reverbSeconds, type FxSettings } from "./clean-dsp";

// How long a clip's sound goes on after the clip ends, for the preview and the export to keep it playing. Not part of
// clean-dsp.ts: the audio worklet is made from that file and never asks this, so it would carry it unused.

export const RING_SECONDS_MAX = 3; // the longest a clip's echo or reverb is let ring on after the clip has ended
// After this many repeats an echo's repeat is 60 dB under the first (each keeps ECHO_FEEDBACK of the one before): gone.
export const ECHO_REPEATS = 8;

// How long a clip with these settings goes on sounding after it ends: an echo for its repeats, a reverb until it
// has died away, one after the other when both are on, and never past RING_SECONDS_MAX. 0 with neither.
export function ringSeconds(fx: FxSettings): number {
  const echo = fx.echo > 0 ? ECHO_REPEATS * echoSeconds(fx.echoTime) : 0;
  const reverb = fx.reverb > 0 ? reverbSeconds(fx.reverbSize) : 0;
  return Math.min(RING_SECONDS_MAX, echo + reverb);
}
