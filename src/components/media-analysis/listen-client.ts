import { musicFacts } from "@/lib/analysis/music";
import type { FromListen, ToListen } from "@/lib/analysis/listen-protocol";
import { soundProfile } from "@/lib/analysis/sound";

export type Heard = Extract<FromListen, { ok: true }>;

// Hears a sound in a worker of its own, started for it and ended after, so a long song never holds up the page. The
// samples are copied over (the page may still be using them). A browser that can't start the worker hears it here.
export function listenOffPage(sides: readonly Float32Array[], sampleRate: number, signal: AbortSignal): Promise<Heard> {
  if (typeof Worker === "undefined") return Promise.resolve({ ok: true, sound: soundProfile(sides, sampleRate), music: musicFacts(sides, sampleRate) });
  return new Promise<Heard>((resolve, reject) => {
    const worker = new Worker(new URL("../../workers/listen.worker.ts", import.meta.url), { type: "module" });
    // The signal outlives this file (it is the editor's), so its listener goes when the file is heard: kept, it would
    // keep the file's whole sound in memory.
    const onAbort = () => {
      end();
      reject(new DOMException("Listening was canceled.", "AbortError"));
    };
    const end = () => {
      worker.terminate();
      signal.removeEventListener("abort", onAbort);
    };
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort);
    worker.onmessage = (event: MessageEvent<FromListen>) => {
      end();
      if (event.data.ok) resolve(event.data);
      else reject(new Error(event.data.message));
    };
    worker.onerror = () => {
      end();
      reject(new Error("The listening worker failed."));
    };
    const copies = sides.map((side) => Float32Array.from(side));
    const message: ToListen = { sides: copies, sampleRate };
    worker.postMessage(message, copies.map((c) => c.buffer));
  });
}
