import type { FxSettings } from "@/lib/audio/clean-dsp";
import { ringSeconds } from "@/lib/audio/ring";
import type { SoundLine } from "@/lib/audio/sound-bus";
import { PRELOAD_SECONDS, mediaWants, needsSeek, stillFx, type MediaWant, type Ringing } from "@/lib/editor/media-plan";
import type { MediaFiles } from "@/lib/media/media-files";
import { PLACEHOLDER_LABELS, playbackFileFor } from "@/lib/media/playback";
import { IMAGE_MAX_SIDE } from "@/lib/media/preview-spec";
import type { AssetView } from "@/lib/media/types";
import type { ResolvedSource } from "@/lib/render/compositor";
import type { MediaClip, TimelineDoc } from "@/lib/timeline";
import { expandNests } from "@/lib/timeline/nest";

// The preview's video, audio and pictures: the browser elements that play the clips under the playhead, and those of
// the clips that start soon, made to do what mediaWants says, and what the compositor draws from them. A clip whose
// slow motion is smoothed also gets a reader of its file's frames, since an element shows only the one frame it has
// reached: the reader's two frames are drawn when it has them, the element's picture otherwise, and the element keeps
// playing for the clip's sound.

// The part of an audio or video element the pool uses.
export type MediaElement = {
  src: string;
  currentTime: number;
  playbackRate: number;
  volume: number;
  muted: boolean;
  readonly paused: boolean;
  readonly readyState: number;
  readonly videoWidth?: number;
  readonly videoHeight?: number;
  readonly duration?: number; // NaN until the element knows its length
  readonly ended?: boolean;
  play(): Promise<void>;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeAttribute(name: string): void;
  load(): void;
};

// The pool's own reader of a file's frames, for a clip whose slow motion is smoothed (frame-decode.ts makes it; the
// rule of which frames is lib/editor/pair-reader.ts). want: the moment the preview shows now. current: the frame shown
// at that moment with the one after it and the mix between them, once it holds them; null until then. close: it reads
// no more.
export type PairDecoder = { want(seconds: number): void; current(): ResolvedSource | null; close(): void };

export type PoolDeps = {
  files: MediaFiles;
  asset(assetId: string): AssetView | undefined;
  loaded(): boolean; // the library has answered at least once
  makeVideo(): MediaElement;
  makeAudio(): MediaElement;
  decodeImage(blob: Blob, maxSide: number): Promise<{ image: CanvasImageSource; width: number; height: number }>;
  objectUrl(blob: Blob): string;
  revokeUrl(url: string): void;
  // Routes an element's sound into the preview's mix, where its gain can go past 1 and the meter reads it. Without
  // it an element keeps to its own volume, which stops at 1.
  line?(el: MediaElement): SoundLine;
  // Opens a reader of two frames on a video file. onReady: the pair for the wanted moment has just been read. Without
  // it a smoothed clip is drawn from its element like any other, one frame at a time.
  openPairs?(blob: Blob, onReady: () => void): PairDecoder;
  now?: () => number; // default Date.now; times the wait before a failed read is tried again
};

export type MediaPool = {
  // Makes the elements match. wants: the clips under the playhead. ahead: clips that start soon, whose elements are made
  // early and wait at their first moment, paused and silent, so that a cut does not wait for an element to load.
  // ringing: clips that have ended while their echo or reverb rings on (ringingAt). Each one's element, while it is still
  // that clip's, stands paused with its line kept at the clip's last gain; a clip under the playhead may take it over,
  // a clip read ahead may not. A line that rang and is no longer ringing is turned down to nothing.
  sync(wants: MediaWant[], ahead?: MediaWant[], ringing?: Ringing[]): void;
  preload(assetIds: string[]): void;
  resolveSource(clip: MediaClip, frame: number): ResolvedSource | null;
  label(clip: MediaClip): string;
  onChange(listener: () => void): () => void; // something new can be drawn
  // Lets go of every element and address. The pool starts empty afterwards and can still be used.
  dispose(): void;
};

export const MAX_IDLE_ELEMENTS = 4;
const RETRY_MS = 10_000; // a read that failed is tried again when its clip is wanted this long after

// The media clips that start after this frame and within PRELOAD_SECONDS of it, the window upcomingAssetIds reads
// files for, as mediaWants has them at their first frame: standing still there, silent.
export function upcomingWants(doc: TimelineDoc, frame: number): MediaWant[] {
  const ahead = frame + PRELOAD_SECONDS * doc.fps;
  const wants: MediaWant[] = [];
  for (const track of expandNests(doc).tracks) {
    for (const clip of track.clips) {
      if (clip.start <= frame || clip.start > ahead) continue;
      wants.push(...mediaWants(doc, clip.start, { playing: false, rate: 1 }).filter((want) => want.clipId === clip.id));
    }
  }
  return wants;
}

// Something read from the browser's files, on its way or not.
type Got<T> = { state: "loading" } | { state: "ready"; value: T } | { state: "failed"; at: number };
type ElementKind = "video" | "audio";
// An element, the clip it plays for and the file it plays. usedAt: the sync that last wanted it. shown: it has had a
// frame of this file, which a browser keeps drawing while it seeks.
// line: its way into the mix, when there is a mix. rings: the line was last given an echo or a reverb, so it may still
// be sounding with its element paused.
type Held = { el: MediaElement; kind: ElementKind; clipId: string; fileId: string; usedAt: number; failed: boolean; shown: boolean; line: SoundLine | null; rings: boolean };

const kindFor = (want: MediaWant): ElementKind => (want.type === "audio" ? "audio" : "video");
const hasData = (held: Held) => !held.failed && held.el.readyState >= 2;
// What can be drawn: data now, or the last frame it showed. A seeking element's readyState drops to HAVE_METADATA until
// the new moment is decoded, yet drawing it gives the frame it had; scrubbing seeks on every move, so asking for data
// alone showed the Loading placeholder for as long as the playhead moved.
const drawable = (held: Held) => !held.failed && (held.el.readyState >= 2 || (held.shown && held.el.readyState >= 1));

export function createMediaPool(deps: PoolDeps): MediaPool {
  const now = deps.now ?? Date.now;
  const listeners = new Set<() => void>();
  // By file id: one blob address per file, shared by its elements, with the file itself for a reader of its frames.
  let addresses = new Map<string, Got<{ url: string; blob: Blob }>>();
  let pairs = new Map<string, { fileId: string; decoder: PairDecoder; usedAt: number }>(); // by clip id: its reader of two frames
  let pictures = new Map<string, Got<ResolvedSource>>(); // by file id: one decoded image per image asset, which plays its original
  let elements = new Map<string, Held>(); // by clip id, so two clips of one asset can show different moments
  let following = new Set<string>(); // the clips whose elements the last sync made follow a want; the rest are idle
  let round = 0; // counts syncs
  let generation = 0; // counts disposals: what was on its way before one is dropped when it arrives

  const changed = () => {
    for (const listener of [...listeners]) listener();
  };
  const failedNow = (): Got<never> => ({ state: "failed", at: now() });
  const retryDue = (got: Got<unknown>) => got.state === "failed" && now() - got.at >= RETRY_MS;
  const fileOf = (assetId: string) => playbackFileFor(deps.asset(assetId)).fileId;

  // The address of a file, read when it has not been. retry: a failed read whose wait is over is read again.
  function address(fileId: string, retry: boolean): Got<{ url: string; blob: Blob }> {
    const known = addresses.get(fileId);
    if (known && !(retry && retryDue(known))) return known;
    const entry: Got<{ url: string; blob: Blob }> = { state: "loading" };
    addresses.set(fileId, entry);
    const started = generation;
    // A read that ends after the pool was let go makes no address: nothing would revoke it.
    const settle = (got: () => Got<{ url: string; blob: Blob }>) => {
      if (started !== generation) return;
      addresses.set(fileId, got());
      changed();
    };
    deps.files.get(fileId).then(
      (got) => settle(() => (got.ok ? { state: "ready", value: { url: deps.objectUrl(got.blob), blob: got.blob } } : failedNow())),
      () => settle(failedNow),
    );
    return entry;
  }

  // A smoothed clip's reader of two frames is told the moment wanted now: its own, or a new one when it has none or
  // the clip's file has changed.
  function smooth(want: MediaWant, fileId: string, blob: Blob): void {
    if (!deps.openPairs) return;
    let pair = pairs.get(want.clipId);
    if (pair && pair.fileId !== fileId) {
      pair.decoder.close();
      pair = undefined;
    }
    if (!pair) {
      // A reader the pool has closed, or one that is not this clip's any more, says nothing.
      const mine: { decoder: PairDecoder | null } = { decoder: null };
      mine.decoder = deps.openPairs(blob, () => {
        if (mine.decoder !== null && pairs.get(want.clipId)?.decoder === mine.decoder) changed();
      });
      pair = { fileId, decoder: mine.decoder, usedAt: round };
      pairs.set(want.clipId, pair);
    }
    pair.usedAt = round;
    pair.decoder.want(want.seconds);
  }

  // The decoded picture of an image's file, read and decoded when it has not been.
  function picture(fileId: string, retry: boolean): Got<ResolvedSource> {
    const known = pictures.get(fileId);
    if (known && !(retry && retryDue(known))) return known;
    const entry: Got<ResolvedSource> = { state: "loading" };
    pictures.set(fileId, entry);
    const started = generation;
    const settle = (got: Got<ResolvedSource>) => {
      if (started !== generation) return;
      pictures.set(fileId, got);
      changed();
    };
    deps.files
      .get(fileId)
      .then(async (got) => {
        if (started !== generation) return; // let go: not worth decoding
        if (!got.ok) return settle(failedNow());
        settle({ state: "ready", value: await deps.decodeImage(got.blob, IMAGE_MAX_SIDE) });
      })
      .catch(() => settle(failedNow()));
    return entry;
  }

  function release({ el, line }: Held): void {
    if (!el.paused) el.pause();
    line?.close();
    el.removeAttribute("src");
    el.load();
  }

  // How loud an element sounds: through its line when it has one, else by its own volume, which a browser refuses
  // above 1.
  // pan: where it sits between left and right, which only a line can change.
  // fx: its sound clean-up, which only a line can do too.
  function loud(held: Held, volume: number, pan = 0, fx: FxSettings | null = null): void {
    const { el, line } = held;
    if (line) {
      line.setGain(volume);
      line.setPan(pan);
      line.setFx(fx);
      held.rings = fx !== null && ringSeconds(fx) > 0;
    } else el.volume = Math.min(volume, 1);
    el.muted = volume === 0;
  }

  // An idle element of this file that has data, for a wanted clip that has none: the one nearest the moment wanted,
  // such as the left piece's after a split or the clip's before it in the same footage. It shows at once, where a new
  // element would show a placeholder until it loads. wanted: the clips this sync wants, whose elements are not idle.
  // busy: the clips whose elements may not be taken: those wanted, and for a clip read ahead those still ringing.
  function takeOver(want: MediaWant, fileId: string, busy: Set<string>): Held | undefined {
    const off = (held: Held) => Math.abs(held.el.currentTime - want.seconds);
    let best: Held | undefined;
    for (const held of elements.values()) {
      if (busy.has(held.clipId) || held.kind !== kindFor(want) || held.fileId !== fileId || !hasData(held)) continue;
      if (!best || off(held) < off(best)) best = held;
    }
    if (!best) return undefined;
    elements.delete(best.clipId);
    best.clipId = want.clipId;
    elements.set(want.clipId, best);
    return best;
  }

  // An idle video element of this file that has data, the one used last: what a clip shows while its own element
  // loads, so that a cut shows the moment just left rather than a placeholder.
  function standIn(fileId: string): Held | undefined {
    let best: Held | undefined;
    for (const held of elements.values()) {
      if (following.has(held.clipId) || held.kind !== "video" || held.fileId !== fileId || !hasData(held)) continue;
      if (!best || held.usedAt > best.usedAt) best = held;
    }
    return best;
  }

  // The element of a wanted clip, playing this file: its own, an idle one it takes over, or a new one.
  function element(want: MediaWant, fileId: string, url: string, busy: Set<string>): Held {
    const known = elements.get(want.clipId) ?? takeOver(want, fileId, busy);
    if (known) {
      if (known.fileId !== fileId) {
        known.fileId = fileId;
        known.failed = false;
        known.shown = false; // a frame of the old file is not this file's
        known.el.src = url;
      }
      return known;
    }
    const kind = kindFor(want);
    const el = kind === "audio" ? deps.makeAudio() : deps.makeVideo();
    const held: Held = { el, kind, clipId: want.clipId, fileId, usedAt: round, failed: false, shown: false, line: deps.line?.(el) ?? null, rings: false };
    const mine = () => elements.get(held.clipId) === held; // a released element's events say nothing
    const onData = () => {
      if (!mine()) return;
      if (el.readyState >= 2) held.shown = true;
      changed();
    };
    el.addEventListener("loadeddata", onData);
    el.addEventListener("seeked", onData);
    el.addEventListener("error", () => {
      if (!mine()) return;
      held.failed = true;
      changed();
    });
    elements.set(want.clipId, held);
    el.src = url;
    return held;
  }

  // Makes an element do what is wanted of it. What the browser refuses is left as it is, and the rest is still done.
  // A moment at or past the end of the file (a crossfade's tail runs on past its out point) holds the last frame:
  // play() on an ended element starts it over from 0, and seeking past the end again would only loop it there.
  // An element that stands still gives its echo and reverb nothing to work on, so its line has them off until it plays.
  function follow(held: Held, want: MediaWant): void {
    const { el } = held;
    const fx = want.rate > 0 ? (want.fx ?? null) : stillFx(want.fx ?? null);
    const end = el.duration !== undefined && Number.isFinite(el.duration) ? el.duration : el.ended ? el.currentTime : null;
    if (end !== null && want.seconds >= end) {
      if (!el.paused) el.pause();
      loud(held, want.volume, want.pan, fx);
      if (!el.ended && el.currentTime < end) el.currentTime = end;
      return;
    }
    if (want.rate > 0) {
      try {
        if (el.playbackRate !== want.rate) el.playbackRate = want.rate;
      } catch {
        // A rate this browser will not play at: the element keeps the one it has.
      }
      if (el.paused) {
        try {
          el.play().catch(() => {});
        } catch {
          // As a rejected play: the next sync asks again.
        }
      }
    } else if (!el.paused) {
      el.pause();
    }
    loud(held, want.volume, want.pan, fx);
    if (needsSeek(el.currentTime, want)) el.currentTime = want.seconds;
  }

  return {
    sync(wants, ahead = [], ringing = []) {
      round += 1;
      // A clip read ahead gets its element as a wanted one does, but a failed read is not tried again for it, and an
      // image needs no element: preload decodes it.
      const soon = ahead.filter((want) => want.type !== "image" && !wants.some((w) => w.clipId === want.clipId));
      const wanted = new Set([...wants, ...soon].map((want) => want.clipId));
      // A clip read ahead waits for its own element rather than cut short another clip's echo or reverb.
      const waiting = new Set([...wanted, ...ringing.map((ring) => ring.clipId)]);
      const followed = new Set<string>();
      const play = (want: MediaWant, retry: boolean, busy: Set<string>) => {
        const fileId = fileOf(want.assetId);
        if (fileId === null) return;
        if (want.type === "image") {
          picture(fileId, retry);
          return;
        }
        const got = address(fileId, retry);
        if (got.state !== "ready") return;
        const held = element(want, fileId, got.value.url, busy);
        held.usedAt = round;
        followed.add(want.clipId);
        follow(held, want);
        if (want.blend && want.type === "video") smooth(want, fileId, got.value.blob);
      };
      for (const want of wants) play(want, true, wanted);
      for (const want of soon) play(want, false, waiting);
      following = followed;
      // A reader of two frames lasts only while its clip is smoothed and wanted, now or soon.
      for (const [clipId, pair] of pairs) {
        if (pair.usedAt === round) continue;
        pair.decoder.close();
        pairs.delete(clipId);
      }
      // A clip that rings on keeps its element's line at its last gain, the element itself standing still, and counts
      // as used now, so it is kept.
      const rang = new Set<string>();
      for (const ring of ringing) {
        const held = elements.get(ring.clipId);
        if (!held?.line || following.has(ring.clipId)) continue;
        held.usedAt = round;
        rang.add(ring.clipId);
        loud(held, ring.volume, ring.pan, ring.fx);
      }
      // The rest are paused, and all but the few used last let go of their file. A line that may still ring, and should
      // not, is turned down, and its echo and reverb are taken off, so they do not go on working on silence for as long
      // as the element is kept.
      const idle = [...elements].filter(([clipId]) => !following.has(clipId)).sort(([, a], [, b]) => b.usedAt - a.usedAt);
      for (const [, held] of idle) if (!held.el.paused) held.el.pause();
      for (const [clipId, held] of idle) {
        if (!held.rings || rang.has(clipId)) continue;
        held.line?.setGain(0);
        held.line?.setFx(null);
        held.rings = false;
      }
      for (const [clipId, held] of idle.slice(MAX_IDLE_ELEMENTS)) {
        release(held);
        elements.delete(clipId);
      }
    },

    preload(assetIds) {
      for (const assetId of assetIds) {
        const asset = deps.asset(assetId);
        const fileId = playbackFileFor(asset).fileId;
        if (asset === undefined || fileId === null) continue;
        if (asset.kind === "image") picture(fileId, false);
        else address(fileId, false);
      }
    },

    resolveSource(clip) {
      const fileId = fileOf(clip.assetId);
      if (fileId === null) return null;
      if (clip.type === "image") {
        const known = pictures.get(fileId);
        return known?.state === "ready" ? known.value : null;
      }
      // Smooth slow motion: the two frames around the moment, when the clip's reader holds them.
      const pair = pairs.get(clip.id);
      const mixed = pair?.fileId === fileId ? pair.decoder.current() : null; // a reader still on the asset's old file shows nothing
      if (mixed) return mixed;
      const own = elements.get(clip.id);
      const current = own?.fileId === fileId ? own : undefined; // an element still on the asset's old file shows nothing
      if (current?.failed) return null; // the placeholder says so
      if (current && hasData(current)) current.shown = true; // data that came without an event still counts
      const held = current && drawable(current) ? current : standIn(fileId);
      if (!held) return null;
      return { image: held.el as unknown as CanvasImageSource, width: held.el.videoWidth ?? 0, height: held.el.videoHeight ?? 0 };
    },

    label(clip) {
      const asset = deps.asset(clip.assetId);
      if (asset === undefined && !deps.loaded()) return PLACEHOLDER_LABELS.loading;
      const file = playbackFileFor(asset);
      if (file.fileId === null) return PLACEHOLDER_LABELS[file.why];
      if (clip.type === "image") {
        return pictures.get(file.fileId)?.state === "failed" ? PLACEHOLDER_LABELS.failed : PLACEHOLDER_LABELS.loading;
      }
      const held = elements.get(clip.id);
      const failed = addresses.get(file.fileId)?.state === "failed" || (held?.fileId === file.fileId && held.failed);
      return failed ? PLACEHOLDER_LABELS.failed : PLACEHOLDER_LABELS.loading;
    },

    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispose() {
      generation += 1;
      for (const held of elements.values()) release(held);
      const readers = [...pairs.values()];
      pairs = new Map(); // first, so a reader that speaks as it closes is not heard
      for (const { decoder } of readers) decoder.close();
      for (const got of addresses.values()) if (got.state === "ready") deps.revokeUrl(got.value.url);
      elements = new Map();
      following = new Set();
      addresses = new Map();
      pictures = new Map();
    },
  };
}
