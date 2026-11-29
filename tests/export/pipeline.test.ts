import { describe, expect, it } from "vitest";
import { runPipeline, type PipelineIO, type PipelineOutput } from "@/lib/export/pipeline";
import { videoSettings } from "@/lib/export/presets";
import type { ExportJob } from "@/lib/export/protocol";
import { DEFAULT_TRANSFORM } from "@/lib/timeline";
import { text, video } from "../editor/fixtures";
import { NO_MEDIA, fakeMediaIO, fakeSoundIO, file, tick, type FakeMediaIO, type FakeMediaOptions, type FakePicture, type FakeSoundOptions } from "./fakes";
import { docWithCaptions } from "../helpers/docs";

const FACE = { family: "Geist", source: 'url("https://app.test/a.woff2")', descriptors: {}, required: true };
const LOCAL = { family: "Geist Fallback", source: "local(Arial)", descriptors: {}, required: false };
const PROBE = { font: '700 100px "Geist"', text: "Hamburgefonstiv", width: 750 };

function job(frames: number, over: Partial<ExportJob> = {}): ExportJob {
  const doc = docWithCaptions("short_9x16");
  if (frames > 0) doc.tracks[1].clips = [text("a", 0, frames)];
  return {
    doc, video: videoSettings({ width: 1080, height: 1920 }, 30)!, acceleration: "no-preference",
    fonts: { families: { Geist: '"Geist"' }, faces: [FACE, LOCAL], probes: [PROBE] }, media: NO_MEDIA, sound: true, ...over,
  };
}

function setup(over: Partial<PipelineIO> = {}, outOver: Partial<PipelineOutput> = {}, media: FakeMediaOptions = {}, sound: FakeSoundOptions = {}) {
  const log: string[] = [];
  const soundLog: string[] = [];
  const blocks: Float32Array[] = [];
  const times: [number, number, number][] = [];
  const out: PipelineOutput = {
    draw: (frame) => { log.push(`draw ${frame}`); },
    addFrame: async (frame, seconds, duration, keyFrame) => { times.push([frame, seconds, duration]); log.push(`frame ${frame}${keyFrame ? " key" : ""}`); },
    addSound: async (startSample, sampleCount, data) => { blocks.push(data); log.push(`sound ${startSample}+${sampleCount}`); },
    finish: async () => { log.push("finish"); return 4_321; },
    cancel: async () => { log.push("cancel"); },
    ...outOver,
  };
  const io: PipelineIO = {
    supported: () => true,
    media: fakeMediaIO({ ...media, log }),
    sound: fakeSoundIO({ ...sound, log: soundLog }),
    loadFace: async (spec) => { log.push(`face ${spec.family}`); return true; },
    measure: (_font, t) => t.length * 50,
    canFinish: () => true,
    canEncode: async (_video, acceleration) => { log.push(`can ${acceleration}`); return true; },
    canEncodeAudio: async () => true,
    open: async (options) => { log.push(`open ${options.acceleration} audio=${options.audio}`); return out; },
    ...over,
  };
  const reports: [number, number][] = [];
  let clock = -60;
  const control = { onProgress: (done: number, total: number) => { reports.push([done, total]); }, now: () => (clock += 60) }; // 60 ms per frame
  return { io, log, soundLog, blocks, times, reports, control };
}

describe("an ordinary export", () => {
  it("loads and checks the fonts, opens the encoder, writes sound and frames in order, and finishes", async () => {
    const { io, log, times, reports, control } = setup();
    expect(await runPipeline(job(4), io, control)).toEqual({ type: "done", bytes: 4_321, hasAudio: true });
    expect(log).toEqual([
      "face Geist", "face Geist Fallback", "can no-preference", "open no-preference audio=true",
      "sound 0+6400", "draw 0", "frame 0 key", "draw 1", "frame 1", "draw 2", "frame 2", "draw 3", "frame 3", "finish",
    ]);
    expect(times).toEqual([[0, 0, 1 / 30], [1, 1 / 30, 1 / 30], [2, 2 / 30, 1 / 30], [3, 3 / 30, 1 / 30]]);
    expect(reports).toEqual([[1, 4], [3, 4], [4, 4]]); // at once, then at most every 100 ms, and always the last frame
  });

  it("asks for a keyframe every two seconds, and writes each second's sound just before its first frame", async () => {
    const { io, log, control } = setup();
    await runPipeline(job(61), io, control);
    expect(log.filter((l) => l.endsWith(" key"))).toEqual(["frame 0 key", "frame 60 key"]);
    expect(log.slice(log.indexOf("frame 29") + 1, log.indexOf("frame 30") + 1)).toEqual(["sound 48000+48000", "draw 30", "frame 30"]);
    expect(log.filter((l) => l.startsWith("sound"))).toEqual(["sound 0+48000", "sound 48000+48000", "sound 96000+1600"]);
  });

  it("never draws the next frame before the encoder has taken the last one", async () => {
    const seen: string[] = [];
    let release = () => {};
    const { io, control } = setup({}, {
      draw: (frame) => { seen.push(`draw ${frame}`); },
      addFrame: (frame) => {
        seen.push(`frame ${frame}`);
        return frame === 0 ? new Promise<void>((resolve) => { release = resolve; }) : Promise.resolve();
      },
    });
    const running = runPipeline(job(2), io, control);
    await tick();
    expect(seen).toEqual(["draw 0", "frame 0"]);
    release();
    expect(await running).toMatchObject({ type: "done" });
    expect(seen).toEqual(["draw 0", "frame 0", "draw 1", "frame 1"]);
  });

  it("passes the try's encoder hint through", async () => {
    const { io, log, control } = setup();
    await runPipeline(job(1, { acceleration: "prefer-software" }), io, control);
    expect(log).toContain("can prefer-software");
    expect(log).toContain("open prefer-software audio=true");
  });

  it("writes no sound track when the browser cannot encode AAC", async () => {
    const { io, log, control } = setup({ canEncodeAudio: async () => false });
    expect(await runPipeline(job(4), io, control)).toEqual({ type: "done", bytes: 4_321, hasAudio: false });
    expect(log).toContain("open no-preference audio=false");
    expect(log.filter((l) => l.startsWith("sound"))).toEqual([]);
  });

  it.each([
    ["a font face that throws", { loadFace: async () => { throw new Error("net"); } }, { type: "failed", code: "font", detail: "Geist" }],
    ["a measure that throws", { measure: () => { throw new Error("no ctx"); } }, { type: "failed", code: "unknown", detail: "no ctx" }],
    ["an AAC check that throws", { canEncodeAudio: async () => { throw new Error("x"); } }, { type: "done", bytes: 4_321, hasAudio: false }],
  ] as const)("never rejects: %s", async (_name, over, result) => {
    const { io, control } = setup(over as Partial<PipelineIO>);
    await expect(runPipeline(job(4), io, control)).resolves.toEqual(result);
  });
});

describe("what stops an export before the first frame", () => {
  it.each([
    ["a browser without the features", { supported: () => false }, "unsupported"],
    ["a font file that does not load", { loadFace: async (spec: { required: boolean }) => !spec.required }, "font"],
    ["a font that measures differently", { measure: (_font: string, t: string) => t.length * 51 }, "font-mismatch"],
    ["a size this computer cannot encode", { canEncode: async () => false }, "size"],
    ["an encoder that does not start", { open: async () => { throw new Error("boom"); } }, "encoder"],
  ] as const)("%s", async (_name, over, code) => {
    const { io, log, control } = setup(over as Partial<PipelineIO>);
    expect(await runPipeline(job(4), io, control)).toMatchObject({ type: "failed", code });
    expect(log.filter((l) => l.startsWith("draw") || l.startsWith("frame") || l === "finish")).toEqual([]);
  });

  it("a graded or stylised project stops where there is no graphics card to draw it; a plain one never asks", async () => {
    for (const extra of [{ adjust: { grain: 0.5 } }, { grade: { gain: { x: 0, y: 0, level: 0.3 } } }, { keyframes: { vhs: [{ at: 0, value: 0 }, { at: 3, value: 1 }] } }]) {
      const graded = job(4);
      graded.doc.tracks[0].clips = [video("v", 0, 4, extra)];
      const without = setup({ canFinish: () => false });
      expect(await runPipeline(graded, without.io, without.control)).toEqual({ type: "failed", code: "effects", detail: "" });
      expect(without.log.filter((l) => l.startsWith("draw") || l.startsWith("open"))).toEqual([]);
    }
    // Colours a canvas draws itself, a grade that changes nothing and an effect at 0 need no card.
    const plain = job(4);
    plain.doc.tracks[1].clips.push(text("b", 10, 4));
    const never = setup({ canFinish: () => { throw new Error("asked"); } });
    expect(await runPipeline(plain, never.io, never.control)).toMatchObject({ type: "done" });
  });

  it("names the font, carries on without a face that only points at an installed font, and refuses an empty project", async () => {
    const failing = setup({ loadFace: async (spec) => !spec.required });
    expect(await runPipeline(job(4), failing.io, failing.control)).toEqual({ type: "failed", code: "font", detail: "Geist" });
    const optional = setup({ loadFace: async (spec) => spec.required });
    expect(await runPipeline(job(4), optional.io, optional.control)).toMatchObject({ type: "done" });
    const off = setup({ measure: (_font, t) => t.length * 51 });
    expect(await runPipeline(job(4), off.io, off.control)).toEqual({ type: "failed", code: "font-mismatch", detail: '700 100px "Geist"' });
    const empty = setup();
    expect(await runPipeline(job(0), empty.io, empty.control)).toEqual({ type: "failed", code: "empty", detail: "" });
    expect(empty.log).toEqual([]);
  });
});

describe("a failure in the middle", () => {
  it("releases the encoder and says what kind of failure it was", async () => {
    const encoder = setup({}, { addFrame: async (frame) => { if (frame === 2) throw new Error("encoder closed"); } });
    expect(await runPipeline(job(4), encoder.io, encoder.control)).toEqual({ type: "failed", code: "encoder", detail: "encoder closed" });
    await tick(); // the cleanup runs after the result
    expect(encoder.log.at(-1)).toBe("cancel");
    expect(encoder.log).not.toContain("finish");

    const drawing = setup({}, { draw: () => { throw new Error("bad clip"); } });
    expect(await runPipeline(job(4), drawing.io, drawing.control)).toEqual({ type: "failed", code: "unknown", detail: "bad clip" });
    await tick();
    expect(drawing.log.at(-1)).toBe("cancel");

    const closing = setup({}, { finish: async () => { throw new Error("disk"); }, cancel: async () => { throw new Error("already closed"); } });
    expect(await runPipeline(job(4), closing.io, closing.control)).toEqual({ type: "failed", code: "encoder", detail: "disk" });
  });

  it("gives its result even when the encoder never lets go", async () => {
    const stuck = setup({}, { addFrame: async () => { throw new Error("encoder closed"); }, cancel: () => new Promise<void>(() => {}) });
    expect(await runPipeline(job(4), stuck.io, stuck.control)).toEqual({ type: "failed", code: "encoder", detail: "encoder closed" });
  });
});

describe("media", () => {
  // c1 draws file prev-a on frames 0 and 1; c2's media was removed, so it draws its placeholder on frames 2 and 3.
  const withMedia = () => {
    const doc = docWithCaptions("short_9x16");
    doc.tracks[0].clips = [video("c1", 0, 2), video("c2", 2, 2, { assetId: "r" })];
    return job(4, { doc, media: { files: { "prev-a": file("a.mp4") }, clips: { c1: { fileId: "prev-a" }, c2: { label: "Media removed" } }, sounds: {} } });
  };

  it("checks every video file before the encoder opens, gives each frame its pictures, and releases them", async () => {
    const seen: string[] = [];
    const { io, log, control } = setup({}, { draw: (frame, sources) => { seen.push(`${frame}:${[...sources.keys()].join(",") || "-"}`); } });
    expect(await runPipeline(withMedia(), io, control)).toEqual({ type: "done", bytes: 4_321, hasAudio: true });
    expect(seen).toEqual(["0:c1", "1:c1", "2:-", "3:-"]);
    expect(log).toEqual([
      "face Geist", "face Geist Fallback", "can no-preference", "can-decode a.mp4", "open no-preference audio=true",
      "sound 0+6400", "open a.mp4", "pictures a.mp4 from 0", "frame 0 key", "frame 1",
      "stop a.mp4 from 0", "dispose a.mp4", "frame 2", "frame 3", "finish",
    ]);
  });

  it("asks the outgoing clip of a crossfade for the moments past its out point, and draws it from them", async () => {
    // c1 uses all of a.mp4, a 2-frame file; c2 crossfades in over it for 2 frames, so c1 is asked for moments past the
    // file's end. mediabunny's samplesAtTimestamps answers each moment with the last sample at or before it, so past
    // the end the real file gives its last frame. The reader below does the same over the fake: it records what it is
    // asked, then walks the fake to each moment's last sample at or before it.
    const doc = docWithCaptions("short_9x16");
    doc.tracks[0].clips = [video("c1", 0, 2), video("c2", 2, 2, { assetId: "b", transitionIn: { kind: "crossfade", frames: 2 } })];
    const media = { files: { "prev-a": file("a.mp4"), "prev-b": file("b.mp4") }, clips: { c1: { fileId: "prev-a" }, c2: { fileId: "prev-b" } }, sounds: {} };
    const asked: Record<string, number[]> = {};
    const seen: string[] = [];
    const { io, control } = setup({}, {
      draw: (frame, sources) => {
        seen.push(`${frame}:${[...sources].map(([id, p]) => `${id}@${(p as FakePicture).at}`).join(",")}`);
      },
    });
    const openVideo = io.media.openVideo;
    io.media.openVideo = async (blob) => {
      const video = await openVideo(blob);
      const last = (blob as File).name === "a.mp4" ? 1 / 30 : Infinity;
      return { ...video, pictures: (seconds, size) => { asked[(blob as File).name] = seconds; return video.pictures(seconds.map((t) => Math.min(t, last)), size); } };
    };
    expect(await runPipeline(job(4, { doc, media }), io, control)).toMatchObject({ type: "done" });
    expect(asked["a.mp4"]).toEqual([0, 1 / 30, 2 / 30, 3 / 30]);
    expect(seen).toEqual(["0:c1@0", `1:c1@${1 / 30}`, `2:c1@${1 / 30},c2@0`, `3:c1@${1 / 30},c2@${1 / 30}`]); // c1 holds its last frame
  });

  it("hands the drawing two frames and a mix for a clip whose slow motion is smoothed, and one picture for any other", async () => {
    // Both clips play a.mp4 at half speed, so every other frame falls halfway between two of the file's frames.
    const doc = docWithCaptions("short_9x16");
    doc.tracks[0].clips = [video("c1", 0, 3, { speed: 0.5, frameBlend: true }), video("c2", 3, 3, { speed: 0.5 })];
    const media = { files: { "prev-a": file("a.mp4") }, clips: { c1: { fileId: "prev-a" }, c2: { fileId: "prev-a" } }, sounds: {} };
    const seen: string[] = [];
    const { io, log, control } = setup({}, {
      draw: (frame, sources) => {
        seen.push(`${frame}:${[...sources].map(([id, p]) => `${id}@${Number((p as FakePicture).at.toFixed(4))}${p.next ? `+${p.next.mix}` : ""}`).join(",")}`);
      },
    });
    expect(await runPipeline(job(6, { doc, media }), io, control)).toMatchObject({ type: "done" });
    expect(seen).toEqual(["0:c1@0", "1:c1@0+0.5", "2:c1@0.0333", "3:c2@0", "4:c2@0.0167", "5:c2@0.0333"]);
    expect(log.filter((line) => /^(pairs|pictures) /.test(line))).toEqual(["pairs a.mp4 from 0", "pictures a.mp4 from 0"]);
  });

  it("decodes each clip at the size the export draws it, from its transform", async () => {
    const doc = docWithCaptions("short_9x16"); // 1080 × 1920, exported at 1080 × 1920
    doc.tracks[0].clips = [video("c1", 0, 2, { transform: { ...DEFAULT_TRANSFORM, fit: "cover", scale: 0.5 } })];
    const { io, control } = setup({}, {}, { videoSize: { width: 3840, height: 2160 } });
    await runPipeline(job(2, { doc, media: { files: { "prev-a": file("a.mp4") }, clips: { c1: { fileId: "prev-a" } }, sounds: {} } }), io, control);
    // Cover draws 2160 → 1920 tall, at half scale 960: the 4K source decodes at 1707 × 960, not at the export's long side.
    expect((io.media as FakeMediaIO).sizes).toEqual(["a.mp4 from 0 1707x960"]);
  });

  it("releases the decoders after the file is finished when a clip runs to the last frame", async () => {
    const doc = docWithCaptions("short_9x16");
    doc.tracks[0].clips = [video("c1", 0, 2)];
    const { io, log, control } = setup();
    await runPipeline(job(2, { doc, media: { files: { "prev-a": file("a.mp4") }, clips: { c1: { fileId: "prev-a" } }, sounds: {} } }), io, control);
    await tick();
    expect(log.slice(-3)).toEqual(["finish", "dispose a.mp4", "stop a.mp4 from 0"]);
  });

  it("stops before the encoder opens when a video cannot be decoded in this browser", async () => {
    const { io, log, control } = setup({}, {}, { decodable: () => false });
    expect(await runPipeline(withMedia(), io, control)).toEqual({ type: "failed", code: "decode", detail: "prev-a" });
    expect(log.filter((l) => l.startsWith("open") || l.startsWith("draw") || l.startsWith("frame"))).toEqual([]);
  });

  it("releases the encoder and the decoders, and says what kind of failure it was, when a decoder breaks", async () => {
    const { io, log, control } = setup({}, {}, { breaks: (_name, at) => at > 0 });
    expect(await runPipeline(withMedia(), io, control)).toEqual({ type: "failed", code: "decode", detail: "decoder closed" });
    await tick();
    expect(log.slice(-3)).toEqual(["cancel", "dispose a.mp4", "stop a.mp4 from 0"]);
    const unreadable = setup({}, {}, { unreadable: () => true });
    expect(await runPipeline(withMedia(), unreadable.io, unreadable.control)).toEqual({ type: "failed", code: "media", detail: "unreadable" });
    await tick();
    expect(unreadable.log.at(-1)).toBe("cancel");
  });

  it("ends the export when one decoder breaks while another never answers", async () => {
    const doc = docWithCaptions("short_9x16");
    doc.tracks[0].clips = [video("c1", 0, 2)];
    doc.tracks.splice(1, 0, { id: "o1", kind: "overlay", name: "Overlay 1", muted: false, hidden: false, locked: false, clips: [video("c3", 0, 2, { assetId: "b" })] });
    const media = { files: { "prev-a": file("a.mp4"), "prev-b": file("b.mp4") }, clips: { c1: { fileId: "prev-a" }, c3: { fileId: "prev-b" } }, sounds: {} };
    // c1 is drawn first and never answers; c3 breaks
    const { io, control } = setup({}, {}, { hangs: (name) => name === "a.mp4", breaks: (name) => name === "b.mp4" });
    expect(await runPipeline(job(2, { doc, media }), io, control)).toEqual({ type: "failed", code: "decode", detail: "decoder closed" });
  });
});

describe("each step names its own failures", () => {
  it("calls a sound block the encoder refused an encoder failure", async () => {
    const { io, control } = setup({}, { addSound: async () => { throw new Error("audio encoder closed"); } });
    expect(await runPipeline(job(4), io, control)).toEqual({ type: "failed", code: "encoder", detail: "audio encoder closed" });
  });

  it("calls a video file that cannot be checked a decode failure", async () => {
    const media = fakeMediaIO();
    const { io, log, control } = setup({ media: { ...media, canDecode: async () => { throw new Error("no demuxer"); } } });
    const doc = docWithCaptions("short_9x16");
    doc.tracks[0].clips = [video("c1", 0, 2)];
    const withVideo = job(2, { doc, media: { files: { "prev-a": file("a.mp4") }, clips: { c1: { fileId: "prev-a" } }, sounds: {} } });
    expect(await runPipeline(withVideo, io, control)).toEqual({ type: "failed", code: "decode", detail: "no demuxer" });
    expect(log.filter((l) => l.startsWith("open"))).toEqual([]);
  });

  it("calls a file that fails to let go between frames a decode failure", async () => {
    const media = fakeMediaIO();
    const brittle = { ...media, openVideo: async (blob: Blob) => ({ ...(await media.openVideo(blob)), dispose: () => { throw new Error("dispose failed"); } }) };
    const { io, control } = setup({ media: brittle });
    const doc = docWithCaptions("short_9x16");
    doc.tracks[0].clips = [video("c1", 0, 2)];
    doc.tracks[1].clips = [text("t", 0, 4)];
    const withVideo = job(4, { doc, media: { files: { "prev-a": file("a.mp4") }, clips: { c1: { fileId: "prev-a" } }, sounds: {} } });
    expect(await runPipeline(withVideo, io, control)).toEqual({ type: "failed", code: "decode", detail: "dispose failed" });
  });

  it("reports progress once a full interval has passed", async () => {
    const { io } = setup();
    const reports: number[] = [];
    let clock = -50;
    await runPipeline(job(6), io, { onProgress: (done) => { reports.push(done); }, now: () => (clock += 50) }); // 50 ms per frame
    expect(reports).toEqual([1, 3, 5, 6]);
  });
});

describe("sound", () => {
  // m1: an audio clip of song.mp3 on frames 0–4 at volume 0.5; the fake file holds 0.5 everywhere
  const withSong = () => {
    const doc = docWithCaptions("short_9x16");
    doc.tracks[3].clips = [video("m1", 0, 4, { type: "audio", assetId: "song", volume: 0.5 })];
    return job(4, { doc, media: { files: { song: file("song.mp3") }, clips: {}, sounds: { m1: "song" } } });
  };

  it("mixes each block from the sounding clips and hands it to the encoder before its first frame", async () => {
    const { io, log, soundLog, blocks, control } = setup();
    expect(await runPipeline(withSong(), io, control)).toEqual({ type: "done", bytes: 4_321, hasAudio: true });
    expect(log.slice(3, 5)).toEqual(["open no-preference audio=true", "sound 0+6400"]);
    expect(soundLog).toEqual(["probe song.mp3", "open song.mp3", "packets song.mp3 0.000-0.183", "stop song.mp3", "dispose song.mp3"]);
    expect(blocks[0]).toHaveLength(12_800);
    expect([blocks[0][6_400], blocks[0][6_401]]).toEqual([0.25, 0.25]);
    expect([blocks[0][0], blocks[0][12_798]]).toEqual([0, 0]);
  });

  it("writes every second, silent ones too, and reads no sound when nothing sounds", async () => {
    const { io, blocks, soundLog, control } = setup();
    await runPipeline(job(61), io, control);
    expect(blocks.map((b) => [b.length, b.every((v) => v === 0)])).toEqual([[96_000, true], [96_000, true], [3_200, true]]);
    expect(soundLog).toEqual([]);
  });

  it("reads no sound where the browser cannot encode AAC", async () => {
    const { io, log, soundLog, control } = setup({ canEncodeAudio: async () => false });
    expect(await runPipeline(withSong(), io, control)).toMatchObject({ type: "done", hasAudio: false });
    expect([soundLog, log.filter((l) => l.startsWith("sound"))]).toEqual([[], []]);
  });

  it("writes no sound track when the page planned none, even where the worker could encode AAC", async () => {
    const { io, log, soundLog, control } = setup(); // canEncodeAudio answers true
    expect(await runPipeline({ ...withSong(), sound: false }, io, control)).toMatchObject({ type: "done", hasAudio: false });
    expect(log).toContain("open no-preference audio=false");
    expect([soundLog, log.filter((l) => l.startsWith("sound"))]).toEqual([[], []]);
  });

  it("stops before the file is made when a clip's sound cannot be decoded", async () => {
    const { io, log, control } = setup({}, {}, {}, { probe: () => "undecodable" });
    expect(await runPipeline(withSong(), io, control)).toEqual({ type: "failed", code: "sound", detail: "song" });
    expect(log.filter((l) => l.startsWith("open") || l.startsWith("sound"))).toEqual([]);
  });

  it("exports a file without a sound track silent", async () => {
    const { io, blocks, soundLog, control } = setup({}, {}, {}, { probe: () => "none" });
    expect(await runPipeline(withSong(), io, control)).toMatchObject({ type: "done" });
    expect([blocks[0].every((v) => v === 0), soundLog]).toEqual([true, ["probe song.mp3"]]);
  });

  it.each([
    ["a decoder error", new Error("decoder error"), "sound"],
    ["a file gone", Object.assign(new Error("gone"), { name: "NotReadableError" }), "media"],
    ["a decoder taken back", Object.assign(new Error("reclaimed"), { name: "QuotaExceededError" }), "encoder"],
  ] as const)("names a sound reader's failure: %s, and lets go after the result", async (_why, error, code) => {
    const { io, log, soundLog, control } = setup({}, {}, {}, { rejectsWith: () => error });
    expect(await runPipeline(withSong(), io, control)).toEqual({ type: "failed", code, detail: error.message });
    await tick();
    expect([log.at(-1), soundLog.slice(-2)]).toEqual(["cancel", ["dispose song.mp3", "stop song.mp3"]]);
  });

  it("a video's picture and sound read one file, each on its own", async () => {
    const doc = docWithCaptions("short_9x16");
    doc.tracks[0].clips = [video("c1", 0, 40)];
    const media = { files: { "prev-a": file("a.mp4") }, clips: { c1: { fileId: "prev-a" } }, sounds: { c1: "prev-a" } };
    const { io, log, soundLog, control } = setup();
    expect(await runPipeline(job(40, { doc, media }), io, control)).toMatchObject({ type: "done" });
    expect(soundLog).toEqual(["probe a.mp4", "open a.mp4", "packets a.mp4 0.000-1.383", "stop a.mp4", "dispose a.mp4"]); // let go after block 1
    expect(log.slice(log.indexOf("sound 48000+16000") + 1).filter((l) => l.startsWith("frame"))).toHaveLength(10); // frames 30–39 still drawn
    expect(log.filter((l) => l === "open a.mp4")).toHaveLength(1);
  });

  it("keeps a picture failure's name mid-file and lets the sound go", async () => {
    const doc = docWithCaptions("short_9x16");
    doc.tracks[0].clips = [video("c1", 0, 90)]; // its sound is open from block 0 to block 2
    const media = { files: { "prev-a": file("a.mp4") }, clips: { c1: { fileId: "prev-a" } }, sounds: { c1: "prev-a" } };
    const { io, soundLog, control } = setup({}, {}, { breaks: (_name, at) => at >= 35 / 30 });
    expect(await runPipeline(job(90, { doc, media }), io, control)).toMatchObject({ type: "failed", code: "decode" });
    await tick();
    expect(soundLog.slice(-2)).toEqual(["dispose a.mp4", "stop a.mp4"]);
  });
});

describe("other kinds of file", () => {
  const made = (format: NonNullable<ExportJob["format"]>, frames = 6, over: Partial<ExportJob> = {}) =>
    job(frames, { format, video: videoSettings({ width: 1080, height: 1920 }, 30, "standard", format)!, ...over });
  const opened = (over: Partial<PipelineIO> = {}) => {
    const formats: string[] = [];
    const asked: string[] = [];
    const base = setup(over);
    const open = base.io.open;
    base.io.open = (options) => (formats.push(`${options.format} ${options.video.width}×${options.video.height}`), open(options));
    if (!over.canEncodeAudio) base.io.canEncodeAudio = async (codec) => (asked.push(codec), true);
    return { ...base, formats, asked };
  };

  it("a WebM goes through the same steps as an MP4, with Opus for its sound", async () => {
    const { io, log, formats, asked, control } = opened();
    expect(await runPipeline(made("webm", 3), io, control)).toEqual({ type: "done", bytes: 4_321, hasAudio: true });
    expect([formats, asked]).toEqual([["webm 1080×1920"], ["opus"]]);
    expect(log.slice(2)).toEqual(["can no-preference", "open no-preference audio=true", "sound 0+4800", "draw 0", "frame 0 key", "draw 1", "frame 1", "draw 2", "frame 2", "finish"]);
  });

  it("a GIF asks for no encoder, has no sound, and draws every second frame, each shown until the next", async () => {
    const { io, log, times, formats, asked, reports, control } = opened({ canEncode: async () => { throw new Error("a GIF never asks"); } });
    expect(await runPipeline(made("gif", 7), io, control)).toEqual({ type: "done", bytes: 4_321, hasAudio: false });
    expect([formats, asked]).toEqual([["gif 270×480"], []]);
    expect(log.slice(2)).toEqual(["open no-preference audio=false", "draw 0", "frame 0 key", "draw 2", "frame 2", "draw 4", "frame 4", "draw 6", "frame 6", "finish"]);
    // Two frames each, and the last one only the frame that is left.
    expect(times.map(([frame, , duration]) => [frame, Math.round(duration * 30)])).toEqual([[0, 2], [2, 2], [4, 2], [6, 1]]);
    expect(reports.at(-1)).toEqual([7, 7]);
  });

  it("a GIF still reads every frame's pictures in order, drawn or not", async () => {
    const d = docWithCaptions("short_9x16");
    d.tracks[0].clips = [video("v", 0, 4)];
    const { io, log, control } = opened();
    const media = { files: { f: file("f") }, clips: { v: { fileId: "f" } }, sounds: {} };
    expect(await runPipeline({ ...made("gif"), doc: d, media }, io, control)).toMatchObject({ type: "done" });
    expect(log.filter((l) => l.startsWith("draw"))).toEqual(["draw 0", "draw 2"]);
  });

  it.each(["m4a", "wav"] as const)("a %s draws nothing and opens no picture: only the sound is written", async (format) => {
    const d = docWithCaptions("short_9x16");
    d.tracks[0].clips = [video("v", 0, 45)];
    const { io, log, formats, asked, reports, control } = opened({ canEncode: async () => { throw new Error("sound alone never asks"); } });
    const media = { files: { f: file("f") }, clips: { v: { fileId: "f" } }, sounds: {} };
    expect(await runPipeline({ ...made(format), doc: d, media }, io, control)).toEqual({ type: "done", bytes: 4_321, hasAudio: true });
    expect(asked).toEqual([format === "wav" ? "pcm" : "aac"]);
    expect(formats).toEqual([`${format} 1080×1920`]);
    expect(log.filter((l) => !l.startsWith("face"))).toEqual(["open no-preference audio=true", "sound 0+48000", "sound 48000+24000", "finish"]);
    expect(reports.at(-1)).toEqual([45, 45]);
  });

  it("a file of sound alone that cannot have its sound is refused, not written empty", async () => {
    const { io, log, control } = opened({ canEncodeAudio: async () => false });
    expect(await runPipeline(made("m4a"), io, control)).toMatchObject({ type: "failed", code: "unsupported" });
    expect(await runPipeline(made("wav", 6, { sound: false }), io, control)).toMatchObject({ type: "failed", code: "unsupported" });
    expect(log.filter((l) => l.startsWith("open"))).toEqual([]);
  });

  it("a job that names no format is an MP4", async () => {
    const { io, formats, asked, control } = opened();
    await runPipeline(job(2), io, control);
    expect([formats, asked]).toEqual([["mp4 1080×1920"], ["aac"]]);
  });
});
