import { ANALYZER_VERSION, type MediaAnalysis } from "@/lib/analysis/types";

// Measurements as a browser would save them: a 12.5 s vertical video with four shots and a sheet of four frames, and
// a 95 s song at 120 beats a minute with a quiet start and a loud chorus.

export const VIDEO_ANALYSIS: MediaAnalysis = {
  version: ANALYZER_VERSION,
  kind: "video",
  seconds: 12.5,
  picture: {
    kind: "video",
    seconds: 12.5,
    width: 1080,
    height: 1920,
    shots: { count: 4, averageSeconds: 3.1, medianSeconds: 3, firstSeconds: 2.4, perMinute: 19.2 },
    cuts: [2.4, 5.6, 9.1],
    speech: null,
    speechSkipped: "off",
    sound: null,
    color: { brightness: 0.52, saturation: 0.41, warmth: 0.18 },
    sheet: { times: [1.2, 4, 7.35, 10.8], columns: 4, rows: 1 },
    analyzedAt: "2026-11-29T12:00:00.000Z",
  },
  sound: {
    loudnessDb: -18.2,
    peakDb: -2.1,
    startsAt: 0.25,
    endsAt: 12.5,
    perSecond: [-30, -20, -19, -18, -18, -40, -41, -17, -16, -12, -18, -19, -20],
    quiet: [{ start: 5.1, end: 6.9 }],
    loud: [{ t: 9.25, db: -9.8 }],
  },
  music: null,
  analyzedAt: "2026-11-29T12:00:00.000Z",
};

const beats = Array.from({ length: 180 }, (_, i) => Math.round((1 + i * 0.5) * 100) / 100);

export const SONG_ANALYSIS: MediaAnalysis = {
  version: ANALYZER_VERSION,
  kind: "audio",
  seconds: 95,
  picture: null,
  sound: { loudnessDb: -11.4, peakDb: -0.4, startsAt: 0.9, endsAt: 92.5, perSecond: Array.from({ length: 95 }, (_, i) => (i < 17 ? -24 : -10)), quiet: [], loud: [] },
  music: {
    bpm: 120,
    confidence: 0.64,
    beats,
    barStarts: beats.filter((_, i) => i % 4 === 0),
    parts: [
      { start: 1, end: 17, level: "quiet", energy: 0.18, jump: 0 },
      { start: 17, end: 49, level: "medium", energy: 0.55, jump: 0.37 },
      { start: 49, end: 81, level: "loud", energy: 0.92, jump: 0.37 },
      { start: 81, end: 91, level: "medium", energy: 0.5, jump: -0.42 },
    ],
    hits: [
      { t: 17, strength: 0.9 },
      { t: 49, strength: 1 },
      { t: 65, strength: 0.8 },
    ],
  },
  analyzedAt: "2026-11-29T12:00:00.000Z",
};

// The smallest JPEG start a sheet check looks for, and some bytes after it.
export const TINY_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 0xff, 0xd9]);
