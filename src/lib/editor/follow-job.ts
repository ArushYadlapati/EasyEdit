import { TRACK_SEARCH, toGray, tracker, type Gray, type Tracker } from "@/lib/media/motion";
import { pace as steadyPace, type Pace } from "@/lib/media/pace";
import { playbackFileFor } from "@/lib/media/playback";
import type { AssetView } from "@/lib/media/types";
import { sourceSeconds } from "@/lib/render/source-time";
import type { MediaClip } from "@/lib/timeline";
import type { Sizer } from "./clip-box";
import { filePlace, followOps, followPlan, pictureToFrame, shownPlace } from "./follow";
import { MESSAGES, explainOpError } from "./messages";
import { scanShare, type ScanStep } from "./scan-step";
import { findClip, type EditorStore } from "./store";

// Follow, run: the video under a text, a shape or an image is read through, what is under the clip at the playhead is
// followed forward as the frames come and backward after, and the clip gets the keyframes that keep it there, as one
// change. The file is the one the preview plays, read from this browser's copy. It says how far it is as it goes and
// can be stopped. What it comes to is said in a notice; it resolves whatever happened.

export const FOLLOW_SIDE = 256; // pixels on the longer side of the frames looked at: a face or a ball is still many pixels across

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

export async function followClip(deps: FollowDeps, clipId: string, run: FollowRun): Promise<void> {
  const { store } = deps;
  const { signal } = run;
  const start = store.getState();
  if (!start.canEdit) return;
  const sizeOf = (video: { assetId: string }) => {
    const asset = deps.asset(video.assetId);
    return asset && asset.width && asset.height ? { width: asset.width, height: asset.height } : null;
  };
  const plan = followPlan(start.doc, clipId, start.playhead, sizeOf);
  if (!plan.ok) return start.notify(plan.why === "not-a-follower" ? "info" : "error", plan.why === "locked" ? explainOpError("TRACK_LOCKED") : MESSAGES.followRefused[plan.why]);
  const { video, follower } = plan;
  const { fps } = start.doc;
  const source = sizeOf(video);

  run.onStep?.({ stage: "reading" });
  const file = playbackFileFor(deps.asset(video.assetId));
  const blob = file.fileId === null ? null : await deps.readFile(file.fileId).catch(() => null);
  if (signal.aborted) return;
  if (!blob) return store.getState().notify("error", MESSAGES.followUnreadable);

  // The part of the file the clip is over, and the moment of it the playhead shows.
  const from = sourceSeconds(video, plan.from, fps);
  const to = sourceSeconds(video, plan.to, fps);
  const wanted = sourceSeconds(video, plan.at, fps);
  // The reading is one part of the work, and following backward from the playhead's frame the other: as much again
  // as the share of the stretch that lies before the playhead.
  const behind = scanShare(wanted, from, to);
  const say = (done: number) => run.onStep?.({ stage: "looking", share: Math.min(1, done / (1 + behind)) });

  const times: number[] = [];
  const early: Gray[] = []; // the frames before the one the playhead shows, kept to follow backward through
  const middle: (Place | null)[] = []; // where the thing is in each frame read, in the frame's pixels
  let first = -1; // the frame read that shows at the playhead
  let frame0: Gray | null = null;
  let place0: Place = { x: 0, y: 0 };
  let forward: Tracker | null = null;
  let lost = false;
  // The place in the playhead's frame under the clip's middle: where the following starts, both ways.
  const begin = (frame: Gray, index: number) => {
    const under = filePlace(video, plan.at, fps, plan.u, plan.v);
    first = index;
    frame0 = frame;
    place0 = { x: under.u * (frame.width - 1), y: under.v * (frame.height - 1) };
    middle[index] = place0;
    forward = tracker(frame, place0.x, place0.y, TRACK_SEARCH);
  };

  const read = await deps
    .scan(blob, from, to, FOLLOW_SIDE, (seconds, rgba, width, height) => {
      if (signal.aborted) return false;
      const frame = toGray(rgba, width, height);
      const index = times.length;
      times.push(seconds);
      if (first < 0) {
        if (seconds < wanted) return void early.push(frame);
        // The first frame at or past the playhead's moment: it or the one before it shows there, whichever is nearer.
        if (index === 0 || Math.abs(times[index - 1] - wanted) > Math.abs(seconds - wanted)) return begin(frame, index);
        begin(early.pop()!, index - 1);
      }
      // Forward, as the frames come. Once the thing is lost there is nothing after it to read for.
      const at = forward!.next(frame);
      middle[index] = at;
      if (!at) return !(lost = true);
      say(scanShare(seconds, from, to));
    })
    .catch(() => false);
  if (signal.aborted) return;
  if (!read || times.length < 2) return store.getState().notify("error", MESSAGES.followUnreadable);
  // A playhead on the very last frame read: the following starts there.
  if (first < 0) begin(early.pop()!, times.length - 1);
  if (!lost) say(1);

  // Backward from the playhead's frame, a frame at a time, with a turn for the page between.
  const breathe = deps.pace ?? steadyPace();
  const backward = tracker(frame0!, place0.x, place0.y, TRACK_SEARCH);
  for (let index = first - 1; index >= 0; index--) {
    await breathe();
    if (signal.aborted) return;
    const at = backward.next(early[index]);
    if (!at) {
      lost = true;
      break;
    }
    middle[index] = at;
    say(1 + (behind * (first - index)) / first);
  }

  // Each frame of the clip takes the place found in the frame of the file it shows.
  const { width, height } = frame0!;
  const shows = readAt(times, video, plan.from, plan.to, fps);
  const found: { frame: number; x: number; y: number }[] = [];
  for (let frame = plan.from; frame < plan.to; frame++) {
    const at = middle[shows[frame - plan.from]];
    if (!at) continue;
    const drawn = shownPlace(video, frame, fps, at.x / (width - 1), at.y / (height - 1));
    found.push({ frame, ...pictureToFrame(start.doc, video, source, drawn.u, drawn.v) });
  }

  // The project may have changed while the file was read: only a clip that is still where it was is given the path.
  const state = store.getState();
  const now = findClip(state.doc, clipId);
  if (!state.canEdit || !now || now.track.locked || now.clip.start !== follower.start || now.clip.duration !== follower.duration) return;
  const ops = followOps(now.clip, found);
  if (ops.length === 0) return state.notify("error", MESSAGES.followLost);
  if (!state.edit(ops, "follow").ok) return;
  state.notify("info", lost ? MESSAGES.followedPart(found.length / fps) : MESSAGES.followed);
}
