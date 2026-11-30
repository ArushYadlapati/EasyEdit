import type { MusicFacts } from "./music";
import type { SoundProfile } from "./sound";

// What the page and the listening worker (src/workers/listen.worker.ts) send each other.
export type ToListen = { sides: Float32Array[]; sampleRate: number };
export type FromListen = { ok: true; sound: SoundProfile | null; music: MusicFacts | null } | { ok: false; message: string };
