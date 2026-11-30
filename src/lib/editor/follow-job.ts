import { cameraWalk, toGray, tracker, type Gray, type Tracker } from "@/lib/media/motion";
import { pace as steadyPace, type Pace } from "@/lib/media/pace";
import { playbackFileFor } from "@/lib/media/playback";
import type { AssetView } from "@/lib/media/types";
import { sourceSeconds } from "@/lib/render/source-time";
import { speedKeys } from "@/lib/timeline/time-map";
import { CROP_PROPS, effectiveTransform, isColorClip, type MediaClip } from "@/lib/timeline";
import { NO_CROP, stretchOf } from "@/lib/timeline/presets";
import type { Sizer } from "./clip-box";
import {
  FOLLOW_SIDE,
  STICK_DEPTH_MAX,
  STICK_DEPTH_MIN,
  STICK_SIDE,
  STICK_STILL,
  STICK_TOLERANCE,
  STICK_UNREAD_MOST,
  filePlace,
  followEnds,
  followOps,
  followPlan,
  pairFits,
  pairSide,
  pairStart,
  pictureToFrame,
  searchAt,
  shownPlace,
  stuckPlaces,
  turnsOf,
  type Ends,
  type FollowPlan,
} from "./follow";
import { maskFollowOps, maskFollowPlan, maskPlace } from "./mask-follow";
import { MESSAGES, explainOpError } from "./messages";
import { scanShare, type ScanStep } from "./scan-step";
import { findClip, type EditorStore } from "./store";

// Follow, run: the video under a text, a shape or an image is read through, what is under the clip at the playhead is
// followed forward as the frames come and backward after, and the clip gets the keyframes that keep it there, as one
// change. The file is the one the preview plays, read from this browser's copy. It says how far it is as it goes and
// can be stopped. What it comes to is said in a notice; it resolves whatever happened.
// With `turn`, the two ends of the clip's own box are followed as well, and the clip also gets the scale and
// rotation keyframes that make it grow and turn with what is under it.

// Every frame of a video between two moments of its file, small, in order (frame-decode's scanFrames).
export type Scan = (
  blob: Blob,
  from: number,
  to: number,
  side: number,
  each: (seconds: number, rgba: Uint8ClampedArray, width: number, height: number) => boolean | void,
) => Promise<boolean>;

export type FollowDeps = {
  store: EditorStore;
  asset(assetId: string): AssetView | undefined;
  readFile(fileId: string): Promise<Blob | null>;
  scan: Scan;
  sizer: Sizer; // what the clip's own box is measured with, for following its two ends
  pace?: Pace; // lets the page have a turn during the part done after the reading
};
export type FollowRun = { signal: AbortSignal; onStep?(step: ScanStep): void };

type Video = MediaClip & { type: "video" };
type Place = { x: number; y: number };
type Way = "forward" | "backward";

// One place followed through the frames read, from where it is in the playhead's frame: forward as the frames come,
// and backward after. found: where it was found in each frame, by the frame's place in the reading.
type Trail = { found: (Place | null)[] } & Record<Way, Tracker>;
function trail(frame: Gray, index: number, start: Place, search: number): Trail {
  const found: (Place | null)[] = [];
  found[index] = start;
  return { found, forward: tracker(frame, start.x, start.y, search), backward: tracker(frame, start.x, start.y, search) };
}

// The size a video's frames are read at for a side asked for, as frame-decode's scanFrames sizes them.
function readSize(source: { width: number; height: number }, side: number): { width: number; height: number } {
  const k = Math.min(1, side / Math.max(source.width, source.height));
  return { width: Math.max(2, Math.round(source.width * k)), height: Math.max(2, Math.round(source.height * k)) };
}

// For each frame of the project from `from` up to `to`, which of the frames read shows there: the one nearest its
// moment of the file, or −1 where none was read within a frame's length of it (the reading stopped short). The
// clip's own clock says which moment that is, so this holds at any speed.
export function readAt(times: readonly number[], video: Video, from: number, to: number, fps: number): number[] {
  const apart = times.length > 1 ? (times[times.length - 1] - times[0]) / (times.length - 1) : 1 / fps;
  const near = Math.max(apart, 1 / fps) * 0.75;
  const out: number[] = [];
  let i = 0;
  for (let frame = from; frame < to; frame++) {
    const wanted = sourceSeconds(video, frame, fps);
    while (i + 1 < times.length && Math.abs(times[i + 1] - wanted) < Math.abs(times[i] - wanted)) i++;
    out.push(times.length > 0 && Math.abs(times[i] - wanted) <= near ? i : -1);
  }
  return out;
}

// What a clip is to follow as the project is now, with the size of the video's picture; null, with the reason said
// in a notice, when it cannot.
function planned(deps: FollowDeps, clipId: string): { doc: ReturnType<EditorStore["getState"]>["doc"]; plan: Extract<FollowPlan, { ok: true }>; source: { width: number; height: number } | null } | null {
  const start = deps.store.getState();
  if (!start.canEdit) return null;
  const sizeOf = (video: { assetId: string }) => {
    const asset = deps.asset(video.assetId);
    return asset && asset.width && asset.height ? { width: asset.width, height: asset.height } : null;
  };
  const plan = followPlan(start.doc, clipId, start.playhead, sizeOf);
  if (plan.ok) return { doc: start.doc, plan, source: sizeOf(plan.video) };
  start.notify(plan.why === "not-a-follower" ? "info" : "error", plan.why === "locked" ? explainOpError("TRACK_LOCKED") : MESSAGES.followRefused[plan.why]);
  return null;
}

// What a path found in a video's file was worked out with: which moment of which file each frame of the project
// shows (its speed curve too, when its speed is keyed), and then, `drawn`, where on the frame its picture is drawn (its place, size, stretch, fit, turn and flips,
// keyed or not, and its steadying), or else the part of its picture its crop leaves, which a video's own mask is
// placed in.
function readWith(video: Video, drawn: boolean): string {
  const t = video.transform;
  const keys = (video.keyframes ?? {}) as Partial<Record<string, unknown>>;
  const clock = [video.assetId, video.start, video.duration, video.in, video.speed, speedKeys(video) ?? []];
  const look = drawn ? [video.steady ?? null, t.x, t.y, t.scale, stretchOf(t), t.fit, t.rotation, !!t.flipH, !!t.flipV] : [t.crop ?? NO_CROP];
  const props = drawn ? ["x", "y", "scale", "rotation"] : CROP_PROPS;
  return JSON.stringify([...clock, ...look, ...props.map((prop) => keys[prop] ?? [])]);
}

// The clip as it is now, if it is still where it was when the job began and may still be changed, and the video read
// still shows the same moments of the same file in the same place: the project may have changed while the file was
// read, and only then is it given the path.
function stillThere(deps: FollowDeps, clipId: string, follower: { start: number; duration: number }, video: Video, drawn = true) {
  const state = deps.store.getState();
  const now = findClip(state.doc, clipId);
  if (!state.canEdit || !now || now.track.locked || now.clip.start !== follower.start || now.clip.duration !== follower.duration) return null;
  const read = findClip(state.doc, video.id)?.clip;
  return read && read.type === "video" && readWith(read as Video, drawn) === readWith(video, drawn) ? now.clip : null;
}

// A stretch of a video's file read through, and a place of it followed from the frame the playhead shows: forward
// as the frames come, and backward after, a frame at a time with a turn for the page between. With `ends`, two more
// places near the ends of a box are followed beside it, for as long as both are found. It says how far it is as it
// goes. null when it was cancelled; "unreadable" when the file could not be read; "small" when the ends are too near
// each other in the frames as they came. found: where each place was in each frame read, by its place in the reading,
// in the frames' own pixels (null where it was not found).
type Through = { video: Video; fps: number; from: number; to: number; at: number; place: { u: number; v: number }; ends: Ends | null; side: number };
type Followed = { times: number[]; size: { width: number; height: number }; middle: (Place | null)[]; ends: [(Place | null)[], (Place | null)[]] | null; lost: boolean };
async function followThrough(deps: FollowDeps, run: FollowRun, job: Through): Promise<Followed | "unreadable" | "small" | null> {
  const { signal } = run;
  const { video, fps, side } = job;
  const search = searchAt(side);

  run.onStep?.({ stage: "reading" });
  const file = playbackFileFor(deps.asset(video.assetId));
  const blob = file.fileId === null ? null : await deps.readFile(file.fileId).catch(() => null);
  if (signal.aborted) return null;
  if (!blob) return "unreadable";

  // The part of the file the stretch is over, and the moment of it the playhead shows.
  const from = sourceSeconds(video, job.from, fps);
  const to = sourceSeconds(video, job.to, fps);
  const wanted = sourceSeconds(video, job.at, fps);
  // The reading is one part of the work, and following backward from the playhead's frame the other: as much again
  // as the share of the stretch that lies before the playhead.
  const behind = scanShare(wanted, from, to);
  const say = (done: number) => run.onStep?.({ stage: "looking", share: Math.min(1, done / (1 + behind)) });

  const times: number[] = [];
  const early: Gray[] = []; // the frames before the one the playhead shows, kept to follow backward through
  let first = -1; // the frame read that shows at the playhead
  let size = { width: 0, height: 0 }; // of the frames read
  // What is followed: the thing under the place, and the two under the ends.
  const trails: { middle: Trail | null; ends: [Trail, Trail] | null } = { middle: null, ends: null };
  const paired: Record<Way, boolean> = { forward: true, backward: true }; // both ends are still found that way
  let small = false; // the ends are too near each other in the frames as they came
  let lost = false; // the middle was lost before the stretch's end, one way or the other
  // The playhead's frame: where the following starts, both ways.
  const begin = (frame: Gray, index: number) => {
    const inFrame = (place: { u: number; v: number }) => ({ x: place.u * (frame.width - 1), y: place.v * (frame.height - 1) });
    first = index;
    size = { width: frame.width, height: frame.height };
    trails.middle = trail(frame, index, inFrame(job.place), search);
    if (!job.ends) return;
    // With nothing to hold on to near an end, the place is still followed, and size and turn left.
    const pair = pairStart(frame, job.ends);
    if (pair === "small") small = true;
    else if (pair !== "bare") trails.ends = [trail(frame, index, pair.a, search), trail(frame, index, pair.b, search)];
  };
  // One frame on, one way: where the middle is in it, or null once it is lost. The ends are followed with it for as
  // long as both are found: one end alone says nothing of size or turn.
  const step = (way: Way, frame: Gray, index: number): Place | null => {
    const { middle, ends } = trails;
    const at = middle![way].next(frame);
    middle!.found[index] = at;
    if (at && ends && paired[way]) {
      const [a, b] = [ends[0][way].next(frame), ends[1][way].next(frame)];
      if (a && b) [ends[0].found[index], ends[1].found[index]] = [a, b];
      else paired[way] = false;
    }
    return at;
  };

  const read = await deps
    .scan(blob, from, to, side, (seconds, rgba, width, height) => {
      if (signal.aborted) return false;
      const frame = toGray(rgba, width, height);
      const index = times.length;
      times.push(seconds);
      if (first < 0) {
        if (seconds < wanted) return void early.push(frame);
        // The first frame at or past the playhead's moment: it or the one before it shows there, whichever is nearer.
        const here = index === 0 || Math.abs(times[index - 1] - wanted) > Math.abs(seconds - wanted);
        begin(here ? frame : early.pop()!, here ? index : index - 1);
        if (small) return false;
        if (here) return;
      }
      // Forward, as the frames come. Once the thing is lost there is nothing after it to read for.
      if (!step("forward", frame, index)) return !(lost = true);
      say(scanShare(seconds, from, to));
    })
    .catch(() => false);
  if (signal.aborted) return null;
  // The ends were too near each other in the playhead's frame, which stopped the reading there: on the stretch's
  // first frame, after one frame read.
  if (small) return "small";
  if (!read || times.length < 2) return "unreadable";
  // A playhead on the very last frame read: the following starts there.
  if (first < 0) begin(early.pop()!, times.length - 1);
  if (small) return "small";
  if (!lost) say(1);

  // Backward from the playhead's frame, a frame at a time, with a turn for the page between.
  const breathe = deps.pace ?? steadyPace();
  for (let index = first - 1; index >= 0; index--) {
    await breathe();
    if (signal.aborted) return null;
    if (!step("backward", early[index], index)) {
      lost = true;
      break;
    }
    say(1 + (behind * (first - index)) / first);
  }
  const ends = trails.ends ? ([trails.ends[0].found, trails.ends[1].found] as [(Place | null)[], (Place | null)[]]) : null;
  return { times, size, middle: trails.middle!.found, ends, lost };
}

export async function followClip(deps: FollowDeps, clipId: string, run: FollowRun & { turn?: boolean }): Promise<void> {
  const { store } = deps;
  const begun = planned(deps, clipId);
  if (!begun) return;
  const { doc, plan, source } = begun;
  const { video, follower } = plan;
  const { fps } = doc;
  // For its size and turn: where the clip's two ends are in the file's picture, and how large the frames are read
  // to keep them apart. Where they would still be too near in frames of that size, it is refused before any reading.
  let wantedEnds: Ends | null = null;
  let side = FOLLOW_SIDE;
  if (run.turn) {
    const drawn = followEnds(doc, plan, deps.sizer, source);
    if (drawn) {
      const inFile = (place: { u: number; v: number }) => filePlace(video, plan.at, fps, place.u, place.v);
      const [a, b, beside] = [inFile(drawn.a), inFile(drawn.b), inFile({ u: drawn.a.u + (drawn.reach?.u ?? 0), v: drawn.a.v + (drawn.reach?.v ?? 0) })];
      wantedEnds = { a, b, reach: { u: beside.u - a.u, v: beside.v - a.v } };
      side = pairSide(wantedEnds, source);
    }
    const frames = source && readSize(source, side);
    if (!wantedEnds || (frames && !pairFits(wantedEnds, frames.width, frames.height))) return store.getState().notify("error", MESSAGES.followRefused.small);
  }

  const got = await followThrough(deps, run, { video, fps, from: plan.from, to: plan.to, at: plan.at, place: filePlace(video, plan.at, fps, plan.u, plan.v), ends: wantedEnds, side });
  if (got === null) return;
  if (got === "unreadable") return store.getState().notify("error", MESSAGES.followUnreadable);
  if (got === "small") return store.getState().notify("error", MESSAGES.followRefused.small);
  const { times, size, lost } = got;

  // Each frame of the clip takes what was found in the frame of the file it shows: the place on the frame of the
  // thing under its middle, and of the two under its ends, in project pixels.
  const onFrame = (frame: number, at: Place) => {
    const drawn = shownPlace(video, frame, fps, at.x / (size.width - 1), at.y / (size.height - 1));
    return pictureToFrame(doc, video, source, drawn.u, drawn.v);
  };
  const inPixels = (place: Place) => ({ x: place.x * doc.width, y: place.y * doc.height });
  const shows = readAt(times, video, plan.from, plan.to, fps);
  const found: { frame: number; x: number; y: number }[] = [];
  const spans: { frame: number; a: Place; b: Place }[] = [];
  for (let frame = plan.from; frame < plan.to; frame++) {
    const index = shows[frame - plan.from];
    const at = got.middle[index];
    if (!at) continue;
    found.push({ frame, ...onFrame(frame, at) });
    const [a, b] = [got.ends?.[0][index], got.ends?.[1][index]];
    if (a && b) spans.push({ frame, a: inPixels(onFrame(frame, a)), b: inPixels(onFrame(frame, b)) });
  }
  const turns = turnsOf(effectiveTransform(follower, plan.at), plan.at, spans);

  const now = stillThere(deps, clipId, follower, video);
  if (!now) return;
  const state = store.getState();
  const ops = followOps(now, found, turns);
  if (ops.length === 0) return state.notify("error", MESSAGES.followLost);
  if (!state.edit(ops, "follow").ok) return;
  const seconds = found.length / fps;
  const alone = lost ? MESSAGES.followedPart(seconds) : MESSAGES.followed;
  if (!run.turn) return state.notify("info", alone);
  if (turns.length < 2) return state.notify("info", alone + MESSAGES.followTurnNone);
  if (turns.length < found.length) return state.notify("info", alone + MESSAGES.followTurnShort(turns.length / fps));
  state.notify("info", lost ? MESSAGES.followedPartTurning(seconds) : MESSAGES.followedTurning);
}

// A mask that follows, run: the video is read through, what is under the mask's middle at the playhead is followed
// forward and backward as Follow does, and the clip (the video itself, or the adjustment layer over it) gets maskX and
// maskY keyframes that keep the middle on it, as one change. Its size and the rest of it stay as they are. What it
// comes to is said in a notice; it resolves whatever happened.
export async function followMask(deps: FollowDeps, clipId: string, run: FollowRun): Promise<void> {
  const { store } = deps;
  const start = store.getState();
  if (!start.canEdit) return;
  const sizeOf = (video: { assetId: string }) => {
    const asset = deps.asset(video.assetId);
    return asset && asset.width && asset.height ? { width: asset.width, height: asset.height } : null;
  };
  const plan = maskFollowPlan(start.doc, clipId, start.playhead, sizeOf);
  if (!plan.ok) {
    if (plan.why === "not-maskable") return;
    return start.notify(plan.why === "not-here" ? "info" : "error", plan.why === "locked" ? explainOpError("TRACK_LOCKED") : MESSAGES.maskFollowRefused[plan.why]);
  }
  const { doc } = start;
  const { video, masked } = plan;
  const source = sizeOf(video);
  const got = await followThrough(deps, run, { video, fps: doc.fps, from: plan.from, to: plan.to, at: plan.at, place: plan.file, ends: null, side: FOLLOW_SIDE });
  if (got === null) return;
  if (got === "unreadable" || got === "small") return store.getState().notify("error", MESSAGES.followUnreadable);
  const { times, size, lost } = got;

  // Each frame of the clip takes where its middle goes for what was found in the frame of the file it shows.
  const shows = readAt(times, video, plan.from, plan.to, doc.fps);
  const found: { frame: number; x: number; y: number }[] = [];
  for (let frame = plan.from; frame < plan.to; frame++) {
    const at = got.middle[shows[frame - plan.from]];
    if (at) found.push({ frame, ...maskPlace(doc, plan, source, frame, { u: at.x / (size.width - 1), v: at.y / (size.height - 1) }) });
  }

  // Only a clip still where it was, with its mask still on, is given the path. A video's own mask is placed in its
  // picture, wherever that is drawn; an adjustment layer's on the frame.
  const now = stillThere(deps, clipId, masked, video, !plan.own);
  if (!now || !isColorClip(now) || !now.mask) return;
  const state = store.getState();
  const ops = maskFollowOps(now, found);
  if (ops.length === 0) return state.notify("error", MESSAGES.maskFollowLost);
  if (state.edit(ops, "follow mask").ok) state.notify("info", lost ? MESSAGES.maskFollowedPart(found.length / doc.fps) : MESSAGES.maskFollowed);
}

// Stick to the background, run: the video under the clip is read through for how the camera moves the whole
// picture, and the clip gets position keyframes that move it the same way from where it is at the playhead, times
// `depth` (1 pinned to the background, below 1 lagging like something far off, above 1 running ahead like something
// near). There is no point to pick, and nothing to lose sight of; where the scene has things at several distances,
// the background is whatever most of the picture does. As one change, said in a notice.
export async function stickClip(deps: FollowDeps, clipId: string, run: FollowRun & { depth: number }): Promise<void> {
  const { store } = deps;
  const { signal } = run;
  const begun = planned(deps, clipId);
  if (!begun) return;
  const { doc, plan, source } = begun;
  const { video, follower } = plan;
  const { fps } = doc;
  const depth = Math.min(STICK_DEPTH_MAX, Math.max(STICK_DEPTH_MIN, run.depth));

  run.onStep?.({ stage: "reading" });
  const file = playbackFileFor(deps.asset(video.assetId));
  const blob = file.fileId === null ? null : await deps.readFile(file.fileId).catch(() => null);
  if (signal.aborted) return;
  if (!blob) return store.getState().notify("error", MESSAGES.followUnreadable);

  const from = sourceSeconds(video, plan.from, fps);
  const to = sourceSeconds(video, plan.to, fps);
  const times: number[] = [];
  const moved: { dx: number; dy: number }[] = []; // the camera's path at each frame read, in shares of the picture
  let unsure = 0;
  const walk = cameraWalk();
  const read = await deps
    .scan(blob, from, to, STICK_SIDE, (seconds, rgba, width, height) => {
      if (signal.aborted) return false;
      const at = walk.next(toGray(rgba, width, height));
      if (!at.sure) unsure++;
      times.push(seconds);
      moved.push({ dx: at.dx / width, dy: at.dy / height });
      run.onStep?.({ stage: "looking", share: scanShare(seconds, from, to) });
    })
    .catch(() => false);
  if (signal.aborted) return;
  if (!read || times.length < 3) return store.getState().notify("error", MESSAGES.followUnreadable);
  // Where the picture has too little in it to tell how it moved, a guess would make the clip wander.
  if (unsure > times.length * STICK_UNREAD_MOST) return store.getState().notify("error", MESSAGES.stickUnsure);

  // Each frame of the clip takes the camera's place at the frame of the file it shows.
  const shows = readAt(times, video, plan.from, plan.to, fps);
  const path: { frame: number; dx: number; dy: number }[] = [];
  for (let frame = plan.from; frame < plan.to; frame++) {
    const index = shows[frame - plan.from];
    if (index >= 0) path.push({ frame, ...moved[index] });
  }
  const places = stuckPlaces(doc, plan, source, fps, path, depth);
  if (places.length < 2) return store.getState().notify("error", MESSAGES.followUnreadable);
  const home = places.find((place) => place.frame === plan.at)!;
  const far = Math.max(...places.map((place) => Math.max(Math.abs(place.x - home.x), Math.abs(place.y - home.y))));
  if (far < STICK_STILL) return store.getState().notify("info", MESSAGES.stickStill);

  const now = stillThere(deps, clipId, follower, video);
  if (!now) return;
  const state = store.getState();
  // The path is kept as it was read: a clip that is to look fixed to the scene has to share the camera's every jolt.
  const ops = followOps(now, places, [], { smooth: 0, tolerance: STICK_TOLERANCE });
  if (ops.length === 0) return state.notify("error", MESSAGES.followUnreadable);
  if (state.edit(ops, "stick to background").ok) state.notify("info", MESSAGES.stuck);
}
