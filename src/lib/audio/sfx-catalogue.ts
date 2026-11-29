import type { AssetKind, AssetView } from "@/lib/media/types";

// The built-in sound kit: whooshes, hits, risers and the like that every project has, with no file behind them. A
// built-in sound is used as any audio file is: an audio clip whose assetId is one of these ids. The sound itself is
// made from numbers when it is first wanted (sfx-synth.ts), the same every time and on every computer, so nothing is
// stored, fetched or licensed. Pure, and read by the server too, which only needs to know the list.

// Every built-in sound's id starts with this. No library asset's id has a colon in it, so the two never meet.
export const SFX_PREFIX = "sfx:";
export const SFX_SAMPLE_RATE = 48_000; // samples a second, the export's own rate
const SFX_CHANNELS = 2;

// The groups the kit is listed in, in order.
export const SOUND_GROUPS = [
  { id: "whoosh", name: "Whooshes" },
  { id: "impact", name: "Impacts" },
  { id: "riser", name: "Risers" },
  { id: "tension", name: "Tension" },
  { id: "small", name: "Small sounds" },
] as const;
export type SoundGroup = (typeof SOUND_GROUPS)[number]["id"];

// seconds: how long the sound is. anchor: the seconds from its start to its hit, the moment to put on a cut: a
// whoosh's pass, an impact's first instant, the top of a riser just before it stops. A sound that hits at once still
// has a few milliseconds of nothing before the hit, so its anchor is small and not 0. A sound with no hit (a drone)
// has 0: it starts on the cut.
const sound = <Id extends string>(id: Id, name: string, group: SoundGroup, seconds: number, anchor: number) => ({ id, name, group, seconds, anchor });

export const BUILT_IN_SOUNDS = [
  sound("sfx:whoosh-short", "Whoosh, short", "whoosh", 0.5, 0.26),
  sound("sfx:whoosh-long", "Whoosh, long", "whoosh", 1.2, 0.75),
  sound("sfx:whoosh-deep", "Whoosh, deep", "whoosh", 0.9, 0.5),
  sound("sfx:swish", "Swish", "whoosh", 0.25, 0.11),
  sound("sfx:impact-hard", "Impact, hard", "impact", 1.2, 0.016),
  sound("sfx:impact-deep", "Impact, deep", "impact", 2.8, 0.016),
  sound("sfx:impact-metal", "Impact, metal", "impact", 2.2, 0.017),
  sound("sfx:boom", "Boom", "impact", 3, 0.02),
  sound("sfx:sub-drop", "Sub drop", "impact", 2.2, 0.019),
  sound("sfx:stinger", "Stinger", "impact", 1.8, 0.31),
  sound("sfx:riser-short", "Riser, short", "riser", 1.5, 1.44),
  sound("sfx:riser-long", "Riser, long", "riser", 4, 3.94),
  sound("sfx:riser-tonal", "Riser, tonal", "riser", 3, 2.94),
  sound("sfx:reverse-swell", "Reverse swell", "riser", 2, 1.96),
  sound("sfx:braam-high", "Horn blast, high", "tension", 2.5, 0.033),
  sound("sfx:braam-low", "Horn blast, low", "tension", 3, 0.046),
  sound("sfx:heartbeat", "Heartbeat", "tension", 1.9, 0.018),
  sound("sfx:pulse", "Pulse", "tension", 2, 0.018),
  sound("sfx:clock", "Clock", "tension", 4, 0.012),
  sound("sfx:drone-dark", "Drone, dark", "tension", 8, 0),
  sound("sfx:drone-tense", "Drone, tense", "tension", 8, 0),
  sound("sfx:tick", "Tick", "small", 0.1, 0.012),
  sound("sfx:glitch-short", "Glitch, short", "small", 0.3, 0.017),
  sound("sfx:glitch-long", "Glitch, long", "small", 0.8, 0.02),
  sound("sfx:shimmer", "Shimmer", "small", 2.5, 0.017),
] as const;

export type SoundId = (typeof BUILT_IN_SOUNDS)[number]["id"];
export type BuiltInSound = { id: SoundId; name: string; group: SoundGroup; seconds: number; anchor: number };

const BY_ID = new Map<string, BuiltInSound>(BUILT_IN_SOUNDS.map((s) => [s.id, s]));

// Whether an id is a built-in sound's and not a library asset's, by its form alone: an id the kit does not have (a
// sound taken out of it, a mistyped one) is still not the library's to look for.
export const isBuiltInSound = (assetId: string | null | undefined): boolean => typeof assetId === "string" && assetId.startsWith(SFX_PREFIX);

// The sound with this id, or undefined when the kit has none.
export const builtInSound = (assetId: string): BuiltInSound | undefined => BY_ID.get(assetId);

// How many samples a side of the sound has, and how long that is in whole milliseconds.
export const soundSamples = (s: BuiltInSound): number => Math.round(s.seconds * SFX_SAMPLE_RATE);
const soundMs = (s: BuiltInSound): number => Math.round(s.seconds * 1000);

// What a project check needs to know of a built-in sound, in the shape the server's own facts have: always there,
// always ready, audio. Undefined for an id the kit does not have, which a check then reports as missing.
export function builtInFact(assetId: string): { id: string; kind: AssetKind; ready: boolean; removed: boolean; durationMs: number | null } | undefined {
  const s = BY_ID.get(assetId);
  return s && { id: s.id, kind: "audio", ready: true, removed: false, durationMs: soundMs(s) };
}

// A built-in sound as the editor's library describes an asset, so everything that reads an asset (the timeline's
// clips, trims, the waveform, the export) reads it as one. Its one file has the sound's own id, and is made by the
// browser, never read from Drive.
export function builtInAsset(s: BuiltInSound): AssetView {
  return {
    id: s.id,
    kind: "audio",
    name: s.name,
    fileName: `${s.id.slice(SFX_PREFIX.length)}.wav`,
    sizeBytes: 44 + soundSamples(s) * SFX_CHANNELS * 2, // the WAV it is played from: a header and 16-bit samples
    status: "ready",
    removed: false,
    durationMs: soundMs(s),
    width: null,
    height: null,
    fps: null,
    hasAudio: true,
    originalFileId: s.id,
    previewStatus: "none",
    previewFileId: null,
    posterFileId: null,
    event: null,
    uploadedBy: "",
    uploadedByName: "Built-in",
    createdAt: "2026-11-29T00:00:00.000Z",
  };
}

// Every built-in sound as a library asset, by id.
export function builtInAssets(): Record<string, AssetView> {
  return Object.fromEntries(BUILT_IN_SOUNDS.map((s) => [s.id, builtInAsset(s)]));
}
