import { isBuiltInSound } from "@/lib/audio/sfx-catalogue";
import { renderSound } from "@/lib/audio/sfx-synth";
import { encodeWav } from "@/lib/audio/wav";
import type { MediaFiles } from "./media-files";

// The media files of an editor, with the built-in sounds among them. A built-in sound's file has the sound's own id
// and is made here the first time it is wanted, as a WAV file, then kept for as long as the editor is open: the
// preview's player, the timeline's waveform and the export all read that one file, so they hear the same samples.
// Nothing is asked of Drive or of this browser's stored files for it, and every other file is read as before.
export function withBuiltInSounds(files: MediaFiles): MediaFiles {
  const made = new Map<string, Blob>();
  return {
    async get(fileId) {
      if (!isBuiltInSound(fileId)) return files.get(fileId);
      const kept = made.get(fileId);
      if (kept) return { ok: true, blob: kept };
      const sound = renderSound(fileId);
      // An id the kit does not have: a sound taken out of it since the project was made.
      if (!sound) return { ok: false, problem: "missing" };
      const blob = new Blob([encodeWav(sound.sides, sound.sampleRate)], { type: "audio/wav" });
      made.set(fileId, blob);
      return { ok: true, blob };
    },
    put: (fileId, blob) => (isBuiltInSound(fileId) ? Promise.resolve() : files.put(fileId, blob)),
  };
}
