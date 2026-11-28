import { ALL_FORMATS, BufferSource, Input, type Source } from "mediabunny";
import type { AssetProbe } from "@/lib/media/types";

// A video's or an audio file's facts, read from its container, or null when the file is neither. Nothing is decoded,
// so it runs where there are no codecs: in the browser's ingest worker (a BlobSource) and on the server for a stock
// file (a BufferSource). It lives beside the worker, not in src/lib: nothing the editor's page loads may import
// mediabunny (tests/editor/purity.test.ts).
export async function probeMedia(source: Source): Promise<AssetProbe | null> {
  const input = new Input({ formats: ALL_FORMATS, source });
  try {
    if (!(await input.canRead())) return null;
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video && !audio) return null;
    const durationMs = Math.round((await input.computeDuration()) * 1000);
    if (!video) return { kind: "audio", durationMs, width: null, height: null, fps: null, hasAudio: true, videoCodec: null };

    const rate = (await video.computePacketStats(100)).averagePacketRate;
    return {
      kind: "video",
      durationMs,
      // As shown: after the pixel shape and the rotation, so these are never swapped. Whole numbers, as the library stores them.
      width: Math.round(await video.getDisplayWidth()),
      height: Math.round(await video.getDisplayHeight()),
      fps: Number.isFinite(rate) && rate > 0 ? Math.round(rate * 100) / 100 : null,
      hasAudio: audio !== null,
      videoCodec: await video.getCodec(),
    };
  } finally {
    input.dispose();
  }
}

// The same, for a whole file already in memory: a stock file the server fetched for an AI agent.
export const probeBytes = (bytes: Uint8Array<ArrayBuffer>): Promise<AssetProbe | null> => probeMedia(new BufferSource(bytes));
