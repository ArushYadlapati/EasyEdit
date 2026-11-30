// Draws, encodes and writes one export. It holds the job's document, its fonts and its media Blobs; no secret, and it
// makes no network request but for the font files the page named. Every decision is in pipeline.ts, decode-pool.ts and
// worker-session.ts; this file wires them to the canvas, the encoders, the decoders and Mediabunny.
import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  BlobSource,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  WavOutputFormat,
  WebMOutputFormat,
  type WrappedCanvas,
} from "mediabunny";
import { canEncodeAac, canEncodeOpus } from "@/lib/export/aac";
import { CHUNK_BYTES, type ChunkBridge, type MuxerChunk } from "@/lib/export/chunk-bridge";
import { createGif, gifDelay, gifStep } from "@/lib/export/gif";
import { fileGone, type MediaIO } from "@/lib/export/decode-pool";
import { jobFontResolver, type FontFaceSpec } from "@/lib/export/fonts";
import { createFinisher } from "@/lib/render/finish-gl";
import { exportPlaceholderLabel } from "@/lib/export/media-schedule";
import { runPipeline, type OpenOptions, type PipelineIO, type PipelineOutput } from "@/lib/export/pipeline";
import { AUDIO, KEYFRAME_SECONDS, encoderConfig, type Acceleration, type SoundCodec, type VideoSettings } from "@/lib/export/presets";
import type { ExportJob, ToWorker } from "@/lib/export/protocol";
import type { SoundIO } from "@/lib/export/sound-pool";
import { createWorkerSession } from "@/lib/export/worker-session";
import { drawFrame, type ResolvedSource } from "@/lib/render/compositor";
import { decodeImage } from "@/lib/render/decode-image";
import { pairSource, pairsAt, type TimedFrame } from "@/lib/render/frame-pairs";

// The typings know only the page's fonts; a worker has its own set.
const fontSet = (self as unknown as { fonts: FontFaceSet }).fonts;

function supported(): boolean {
  return (
    typeof OffscreenCanvas !== "undefined" &&
    typeof VideoEncoder !== "undefined" &&
    typeof VideoFrame !== "undefined" &&
    typeof FontFace !== "undefined" &&
    "fonts" in self
  );
}

async function loadFace(spec: FontFaceSpec): Promise<boolean> {
  try {
    const face = new FontFace(spec.family, spec.source, spec.descriptors as FontFaceDescriptors);
    await face.load();
    fontSet.add(face);
    return face.status === "loaded";
  } catch {
    return false;
  }
}

let measuring: OffscreenCanvasRenderingContext2D | null = null;

// The worker's own finisher: the one every frame of the export is graded and stylised with.
const finisher = createFinisher();

// Whether it works here, found by finishing a blank picture two pixels a side.
function canFinish(): boolean {
  if (typeof OffscreenCanvas === "undefined") return false;
  const blank = new OffscreenCanvas(2, 2);
  if (!blank.getContext("2d")) return false;
  const none = { sharpen: 0, grain: 0, pixelate: 0, split: 0, glitch: 0, vhs: 0, glow: 0, glowSpread: 0, glowThreshold: 0, dirBlur: 0, dirBlurAngle: 0, zoomBlur: 0 };
  return finisher(blank, 2, 2, { style: none, grade: null, project: { width: 2, height: 2 }, scale: 1, time: 0 }) !== null;
}

function measure(font: string, text: string): number {
  measuring ??= new OffscreenCanvas(1, 1).getContext("2d");
  if (!measuring) throw new Error("The measuring canvas has no 2D context.");
  measuring.font = font;
  return measuring.measureText(text).width;
}

async function canEncode(video: VideoSettings, acceleration: Acceleration): Promise<boolean> {
  try {
    return (await VideoEncoder.isConfigSupported(encoderConfig(video, acceleration))).supported === true;
  } catch {
    return false;
  }
}

// Mediabunny reads each Blob in place; a sink makes OffscreenCanvases here, with the file's rotation drawn in.
const media: MediaIO = {
  async canDecode(blob) {
    // A read-ahead that fails while nothing waits for it is dropped: the read that needs those bytes fails through its reader.
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob, { handleUnhandledError: () => {} }) });
    try {
      const track = await input.getPrimaryVideoTrack();
      return track !== null && (await track.canDecode());
    } catch (error) {
      if (fileGone(error)) throw error;
      return false;
    } finally {
      input.dispose();
    }
  },
  async openVideo(blob) {
    // A read-ahead that fails while nothing waits for it is dropped: the read that needs those bytes fails through its reader.
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob, { handleUnhandledError: () => {} }) });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("The file has no video track.");
      const width = await track.getDisplayWidth();
      const height = await track.getDisplayHeight();
      // A size smaller than the file's is drawn by the sink; the file's own size needs no resizing. Either way a moment
      // past the file's end gives its last frame (canvasesAtTimestamps, or the walk's last frame held), which the pool
      // passes on.
      const sized = (size: { width: number; height: number }) =>
        size.width < width || size.height < height ? { width: size.width, height: size.height, fit: "fill" as const } : {};
      return {
        firstTimestamp: await track.getFirstTimestamp(),
        width,
        height,
        pictures: (seconds, size, blend) => {
          const sink = new CanvasSink(track, { ...sized(size), poolSize: 2 });
          return blend ? mixedPictures(sink, seconds) : pictures(sink.canvasesAtTimestamps(seconds));
        },
        dispose: () => input.dispose(),
      };
    } catch (error) {
      input.dispose();
      throw error;
    }
  },
  async decodeImage(blob, size) {
    const decoded = await decodeImage(blob, size);
    return { ...decoded, close: () => decoded.image.close() };
  },
};

// The sound decoders: their own Input per file, apart from the pictures', so one letting go never cuts the other.
const soundIO: SoundIO = {
  async probe(blob) {
    // A read-ahead that fails while nothing waits for it is dropped: the read that needs those bytes fails through its reader.
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob, { handleUnhandledError: () => {} }) });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) return "none";
      return (await track.canDecode()) ? "decodable" : "undecodable";
    } finally {
      input.dispose();
    }
  },
  async open(blob) {
    // A read-ahead that fails while nothing waits for it is dropped: the read that needs those bytes fails through its reader.
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob, { handleUnhandledError: () => {} }) });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track) throw new Error("The file has no sound track.");
      const sink = new AudioSampleSink(track);
      return { packets: (from, to) => sink.samples(from, to), dispose: () => input.dispose() };
    } catch (error) {
      input.dispose();
      throw error;
    }
  },
};

// A sink's canvases as the pool's pictures. Returning early stops the sink and closes what it holds. The last two
// canvases it gave (the sink's pool) are shrunk to nothing at the end, so their memory goes at once, not whenever
// the worker's garbage collector runs: a montage of many short cuts makes a sink per cut.
async function* pictures(canvases: AsyncGenerator<WrappedCanvas | null, void, unknown>): AsyncGenerator<ResolvedSource | null, void, unknown> {
  const given: (OffscreenCanvas | HTMLCanvasElement)[] = []; // poolSize 2: the sink reuses two canvases, so this holds two at most
  try {
    for await (const wrapped of canvases) {
      if (wrapped && !given.includes(wrapped.canvas)) given.push(wrapped.canvas);
      yield wrapped ? { image: wrapped.canvas, width: wrapped.canvas.width, height: wrapped.canvas.height } : null;
    }
  } finally {
    for (const canvas of given) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

// The pictures of a clip whose slow motion is smoothed. The file's frames are walked in order from the one shown at
// the clip's first moment (the sink starts there), and each moment gets the frame shown then with, where it falls
// between two, the one after it and the mix (frame-pairs.ts); the compositor mixes them. Only two frames are ever held,
// which are the sink's two canvases: the next frame is drawn over the older one once no moment needs it. A slowed
// clip decodes each frame of its file once either way, so this costs no more decoding. The same clean-up as above.
async function* mixedPictures(sink: CanvasSink, seconds: number[]): AsyncGenerator<ResolvedSource | null, void, unknown> {
  if (seconds.length === 0) return;
  type Canvas = OffscreenCanvas | HTMLCanvasElement;
  const given: Canvas[] = []; // poolSize 2: two at most
  const walk = sink.canvases(seconds[0]);
  const frames: AsyncIterator<TimedFrame<Canvas>> = {
    async next() {
      const got = await walk.next();
      if (got.done) return { done: true, value: undefined };
      if (!given.includes(got.value.canvas)) given.push(got.value.canvas);
      return { done: false, value: { picture: got.value.canvas, timestamp: got.value.timestamp } };
    },
    async return() {
      await walk.return();
      return { done: true, value: undefined };
    },
  };
  try {
    for await (const pair of pairsAt(frames, seconds)) yield pair && pairSource(pair);
  } finally {
    for (const canvas of given) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

// Whether this worker can make a format's sound. The mix itself (a WAV) needs no encoder.
const canEncodeSound = (codec: SoundCodec): Promise<boolean> => (codec === "pcm" ? Promise.resolve(true) : codec === "opus" ? canEncodeOpus() : canEncodeAac());

// A GIF: no encoder and no muxer. Each frame is read back from the canvas, written as a GIF frame (gif.ts) and sent to
// the page in order; nothing is ever gone back to.
async function openGif(video: VideoSettings, bridge: ChunkBridge, draw: PipelineOutput["draw"], ctx: OffscreenCanvasRenderingContext2D): Promise<PipelineOutput> {
  const writer = new WritableStream<MuxerChunk>(bridge.sink).getWriter();
  const gif = createGif(video.width, video.height);
  const step = gifStep(video.fps);
  let position = 0;
  const write = async (data: Uint8Array<ArrayBuffer>) => {
    await writer.write({ type: "write", data, position });
    position += data.byteLength;
  };
  await write(gif.header as Uint8Array<ArrayBuffer>);
  return {
    draw,
    addFrame: (frame) => write(gif.frame(ctx.getImageData(0, 0, video.width, video.height).data, gifDelay(frame, step, video.fps)) as Uint8Array<ArrayBuffer>),
    async addSound() {},
    async finish() {
      await write(gif.trailer as Uint8Array<ArrayBuffer>);
      await writer.close();
      return bridge.bytes();
    },
    cancel: () => writer.abort().catch(() => {}),
  };
}

async function open(job: ExportJob, options: OpenOptions, bridge: ChunkBridge): Promise<PipelineOutput> {
  const { video, format } = options;
  const canvas = new OffscreenCanvas(video.width, video.height);
  // Default options, like the preview's canvas, so text is drawn the same way. A GIF's frames are read back from it.
  const ctx = canvas.getContext("2d", format === "gif" ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error("The export canvas has no 2D context."); // Task 20 finds this string in the built worker
  ctx.setTransform(video.width / job.doc.width, 0, 0, video.height / job.doc.height, 0, 0); // drawFrame draws in project pixels
  const resolveFont = jobFontResolver(job.fonts.families);
  const placeholderLabel = exportPlaceholderLabel(job.media.clips);
  const draw: PipelineOutput["draw"] = (frame, sources) =>
    drawFrame(ctx, job.doc, frame, { resolveFont, placeholderLabel, finish: finisher, resolveSource: (clip) => sources.get(clip.id) ?? null });
  if (format === "gif") return openGif(video, bridge, draw, ctx);

  const webm = format === "webm";
  const soundOnly = format === "m4a" || format === "wav";
  const output = new Output({
    // The index at the end on every path: the worker never holds the file, and every destination patches the start (Task 10).
    format: format === "wav" ? new WavOutputFormat() : webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: false }),
    target: new StreamTarget(new WritableStream(bridge.sink), { chunked: true, chunkSize: CHUNK_BYTES }),
  });
  const picture = soundOnly
    ? null
    : new CanvasSource(canvas, {
        codec: webm ? "vp9" : "avc",
        quality: new Quality({ bitrate: video.bitrate }),
        fullCodecString: video.codec,
        hardwareAcceleration: options.acceleration,
        latencyMode: "quality", // never drop a frame
        keyFrameInterval: KEYFRAME_SECONDS,
      });
  if (picture) output.addVideoTrack(picture, { frameRate: video.fps }); // snaps every timestamp to the frame rate: the length is exact
  // No `transform` here: its resampler holds five seconds back, and every block is already 48 kHz stereo.
  const sound = !options.audio
    ? null
    : format === "wav"
      ? new AudioSampleSource({ codec: "pcm-s16" })
      : new AudioSampleSource({ codec: webm ? "opus" : "aac", quality: new Quality({ bitrate: AUDIO.bitrate }) });
  if (sound) output.addAudioTrack(sound);
  await output.start();

  return {
    draw: picture ? draw : () => {},
    addFrame: async (_frame, seconds, duration, keyFrame) => void (await picture?.add(seconds, duration, { keyFrame })),
    async addSound(startSample, _sampleCount, data) {
      const sample = new AudioSample({
        data, format: "f32",
        numberOfChannels: AUDIO.channels, sampleRate: AUDIO.sampleRate, timestamp: startSample / AUDIO.sampleRate,
      });
      try {
        await sound?.add(sample);
      } finally {
        sample.close();
      }
    },
    async finish() {
      picture?.close();
      sound?.close();
      await output.finalize();
      return bridge.bytes();
    },
    cancel: () => output.cancel(),
  };
}

// The PipelineIO for one job.
function makeIO(job: ExportJob, bridge: ChunkBridge): PipelineIO {
  return { supported, loadFace, measure, canFinish, canEncode, canEncodeAudio: canEncodeSound, media, sound: soundIO, open: (options) => open(job, options, bridge) };
}

const session = createWorkerSession(
  (job, bridge, control) => runPipeline(job, makeIO(job, bridge), control),
  (message, transfer) => self.postMessage(message, { transfer }),
  () => performance.now(),
);

self.addEventListener("message", (event: MessageEvent<ToWorker>) => session.receive(event.data));
self.addEventListener("messageerror", () => session.crash("A message could not be read."));
self.addEventListener("unhandledrejection", (event) => session.crash(String(event.reason)));
