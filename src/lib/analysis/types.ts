import { z } from "zod";
import { VideoAnalysis } from "@/lib/style/types";
import { MUSIC_LIMITS } from "./music";
import { SOUND_LIMITS } from "./sound";

// What a browser measured in one file of a space's media library, as the server keeps it for agents: for a video, how
// it is cut and a sheet of its frames (the same facts a style keeps for a reference video); for anything with sound,
// how its sound runs; for music, its beat. Checked here, so a browser can only save what makes sense.

// Raised when the measuring changes, so files measured the old way are measured again.
export const ANALYZER_VERSION = 1;

const MAX_SECONDS = 4 * 60 * 60;
const Seconds = z.number().min(0).max(MAX_SECONDS);
const Db = z.number().min(-120).max(20);
const inOrder = (times: readonly number[]) => times.every((t, i) => i === 0 || t >= times[i - 1]);

export const SoundProfile = z.strictObject({
  loudnessDb: Db,
  peakDb: Db,
  startsAt: Seconds,
  endsAt: Seconds,
  perSecond: z.array(z.number().int().min(-120).max(20)).max(SOUND_LIMITS.seconds),
  quiet: z.array(z.strictObject({ start: Seconds, end: Seconds })).max(SOUND_LIMITS.quiet),
  loud: z.array(z.strictObject({ t: Seconds, db: Db })).max(SOUND_LIMITS.loud),
});
export type SoundProfile = z.infer<typeof SoundProfile>;

export const MusicFacts = z.strictObject({
  bpm: z.number().min(30).max(300),
  confidence: z.number().min(0).max(1),
  beats: z.array(Seconds).max(MUSIC_LIMITS.beats).refine(inOrder, "in time order"),
  barStarts: z.array(Seconds).max(MUSIC_LIMITS.bars).refine(inOrder, "in time order"),
  parts: z
    .array(
      z.strictObject({
        start: Seconds,
        end: Seconds,
        level: z.enum(["quiet", "medium", "loud"]),
        energy: z.number().min(0).max(1),
        jump: z.number().min(-1).max(1),
      }),
    )
    .max(MUSIC_LIMITS.sections),
  hits: z.array(z.strictObject({ t: Seconds, strength: z.number().min(0).max(1) })).max(MUSIC_LIMITS.hits),
});
export type MusicFacts = z.infer<typeof MusicFacts>;

export const MediaAnalysis = z.strictObject({
  version: z.number().int().min(1).max(1000),
  kind: z.enum(["video", "audio"]),
  seconds: z.number().positive().max(MAX_SECONDS),
  picture: VideoAnalysis.nullable(), // video only
  sound: SoundProfile.nullable(),
  music: MusicFacts.nullable(),
  analyzedAt: z.iso.datetime(),
});
export type MediaAnalysis = z.infer<typeof MediaAnalysis>;
