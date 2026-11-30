// Listens to one file's sound off the page, so a long song doesn't stop the editor: how its sound runs over time and,
// for music, its beat (src/lib/analysis). The sound comes in as samples the page decoded; only numbers go back.
import { musicFacts } from "@/lib/analysis/music";
import { soundProfile } from "@/lib/analysis/sound";
import type { FromListen, ToListen } from "@/lib/analysis/listen-protocol";

const post = (message: FromListen) => self.postMessage(message);

self.onmessage = (event: MessageEvent<ToListen>) => {
  const { sides, sampleRate } = event.data;
  try {
    post({ ok: true, sound: soundProfile(sides, sampleRate), music: musicFacts(sides, sampleRate) });
  } catch (error) {
    post({ ok: false, message: error instanceof Error ? error.message : String(error) });
  }
};
