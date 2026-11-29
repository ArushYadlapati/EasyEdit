import { LastingTrouble, type Measured } from "@/lib/analysis/runner";
import { ANALYZER_VERSION, MediaAnalysis } from "@/lib/analysis/types";
import type { AssetView } from "@/lib/media/types";
import { AnalyzeError, analyzeVideo, failureReason, filesToTry, type AnalyzeDeps } from "../style/analyze-video";
import type { Heard } from "./listen-client";

// What measuring needs from the page: what a style's look-over needs, and a way to hear a sound (in a worker, on the page).
export type MeasureDeps = AnalyzeDeps & { listen(sides: readonly Float32Array[], sampleRate: number, signal: AbortSignal): Promise<Heard> };

// Measures one file of the media library in this browser, for agents: a video's shots and a sheet of its frames (the
// same look-over a style gives a reference video, without hearing its words: Auto captions keeps those), and for
// anything with sound, how its sound runs and, for music, its beat. Only the numbers and the sheet leave the browser.

// The longest files measured in the background: reading every frame of a long video, or holding a long song's sound
// in memory, is too much to do unasked.
export const BACKGROUND_LIMITS = { videoSeconds: 30 * 60, soundSeconds: 60 * 60 } as const;

const canceled = () => new DOMException("Measuring was canceled.", "AbortError");

// The sound of the first of the asset's files that has sound this browser can read, or null.
async function readSound(asset: AssetView, deps: MeasureDeps, signal: AbortSignal) {
  for (const id of filesToTry(asset)) {
    const got = await deps.files.get(id).catch(() => null);
    if (signal.aborted) throw canceled();
    if (!got || !got.ok) continue;
    const decoded = await deps.decodeSound(got.blob).catch(() => null);
    if (signal.aborted) throw canceled();
    if (decoded?.ok) return decoded.sound;
  }
  return null;
}

export async function measureMedia(asset: AssetView, deps: MeasureDeps, signal: AbortSignal): Promise<Measured> {
  if (asset.kind !== "video" && asset.kind !== "audio") throw new LastingTrouble("Only a video or audio file is measured.");
  const known = asset.durationMs !== null && asset.durationMs > 0 ? asset.durationMs / 1000 : null;

  let picture: MediaAnalysis["picture"] = null;
  let sheet: Blob | null = null;
  if (asset.kind === "video") {
    if (known !== null && known > BACKGROUND_LIMITS.videoSeconds) throw new LastingTrouble("The video is too long to look over in the background.");
    try {
      // Its sound is measured below, the more fully; its words are Auto captions' to hear.
      const looked = await analyzeVideo({ ...asset, hasAudio: false }, deps, { signal, listen: false });
      picture = looked.analysis;
      sheet = looked.sheet;
    } catch (error) {
      if (error instanceof AnalyzeError) throw new LastingTrouble(failureReason(error));
      throw error;
    }
  }
  const seconds = picture?.seconds ?? known;

  const hasSound = asset.kind === "audio" || asset.hasAudio;
  const sound = hasSound && (seconds === null || seconds <= BACKGROUND_LIMITS.soundSeconds) ? await readSound(asset, deps, signal) : null;
  if (signal.aborted) throw canceled();
  if (asset.kind === "audio" && !sound) throw new LastingTrouble("The sound couldn't be read in this browser.");
  const length = seconds ?? (sound ? sound.sides[0].length / sound.sampleRate : null);
  if (!(length && length > 0)) throw new LastingTrouble("The file has no length.");

  const heard = sound ? await deps.listen(sound.sides, sound.sampleRate, signal) : null;
  if (signal.aborted) throw canceled();

  const candidate: MediaAnalysis = {
    version: ANALYZER_VERSION,
    kind: asset.kind,
    seconds: Math.round(length * 1000) / 1000,
    picture,
    sound: heard?.sound ?? null,
    music: heard?.music ?? null,
    analyzedAt: deps.now().toISOString(),
  };
  const checked = MediaAnalysis.safeParse(candidate);
  if (!checked.success) throw new LastingTrouble("What was measured didn't check.");
  return { analysis: checked.data, sheet };
}
