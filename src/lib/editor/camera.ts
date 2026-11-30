import { applyTo, invert, type Matrix } from "@/lib/render/affine";
import { cameraMatrix, cameraOver, cameraView, camerasAt, depthOf, isCamera, takesDepth, throughCamera, type CameraView } from "@/lib/timeline/camera";
import { effectiveTransform } from "@/lib/timeline/keyframes";
import { DEFAULT_TRANSFORM } from "@/lib/timeline/presets";
import { applyOps, prepareOps, type Clip, type OpInput, type TimelineDoc, type Transform } from "@/lib/timeline";
import { addInFrontOps, type FrontPlan } from "./adjustment";
import type { Point } from "./board";

// The editor's side of cameras: adding one, whether a clip has a camera in front of it, and where the board shows a
// clip a camera moves.

// How long a new camera lasts, where it has the room.
export const CAMERA_SECONDS = 5;

// A new camera starting at the frame, looking at the middle at its own size, so nothing moves until it is set. It goes
// in front of every picture as an adjustment layer does (addInFrontOps): it moves the pictures under it, and the text
// and shapes in front of it stay where they are.
export function addCameraOps(doc: TimelineDoc, frame: number, ids: { clip: string; track: string }): FrontPlan {
  return addInFrontOps(doc, frame, ids, CAMERA_SECONDS, (duration) => ({ id: ids.clip, type: "camera" as const, start: frame, duration, transform: { ...DEFAULT_TRANSFORM } }));
}

// Whether a camera sits on a track in front of the clip's own, at any time: only then can a camera move it, so only
// then has its Depth anything to do. A clip a camera never moves (captions, an adjustment layer, a camera) has none.
export function cameraInFront(doc: TimelineDoc, clipId: string): boolean {
  const at = doc.tracks.findIndex((track) => track.clips.some((clip) => clip.id === clipId));
  if (at < 0 || !takesDepth(doc.tracks[at].clips.find((clip) => clip.id === clipId)!)) return false;
  return doc.tracks.some((track, i) => i > at && track.clips.some(isCamera));
}

// How a camera shows a clip on the board: where it looks and the clip's depth, and the same as the matrix that takes
// a point of the frame where the clip's own place puts it to where it is drawn, in project pixels.
export type BoardLens = { view: CameraView; depth: number; matrix: Matrix };

const isIdentity = (m: Matrix) => m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0;

// For the project's own tracks at a frame: the camera's move of a clip on the track at this place in doc.tracks, as
// the compositor draws it at the frame (its keyframes and its shake in), or null where no camera moves it (none in
// front, one at rest or not on yet, a clip at depth 0, or a kind of clip a camera never moves).
export function boardLenses(doc: TimelineDoc, frame: number): (trackAt: number, clip: Clip) => BoardLens | null {
  const cameras = camerasAt(doc.tracks, frame);
  if (cameras.length === 0) return () => null;
  const views = new Map<string, CameraView>();
  return (trackAt, clip) => {
    if (!takesDepth(clip)) return null;
    const depth = depthOf(clip);
    const camera = cameraOver(cameras, trackAt);
    if (!camera || depth <= 0) return null;
    let view = views.get(camera.id);
    if (!view) {
      view = cameraView(camera, effectiveTransform(camera, frame), frame, doc);
      views.set(camera.id, view);
    }
    const matrix = cameraMatrix(view, depth, doc);
    return isIdentity(matrix) ? null : { view, depth, matrix };
  };
}

// Where the board shows a clip of the project's own tracks at a frame: its own place there, through the camera that
// moves it. The very transform effectiveTransform gives where no camera does.
export function boardPlace(doc: TimelineDoc, clip: Clip, frame: number): Transform {
  const own = effectiveTransform(clip, frame);
  const trackAt = doc.tracks.findIndex((track) => track.clips.includes(clip));
  const lens = trackAt < 0 ? null : boardLenses(doc, frame)(trackAt, clip);
  return lens ? throughCamera(own, lens.view, lens.depth, doc) : own;
}

// A point where a camera draws it, back to where the clip's own place puts it, in project pixels: what a drag on the
// board writes. Null when the camera has zoomed the clip to next to nothing.
export function unCamera(camera: Matrix, p: Point): Point | null {
  const back = invert(camera);
  return back && applyTo(back, p.x, p.y);
}

// Ops that add a clip put on the board with the pointer (a click of the Text tool, a shape drawn with a drag), with the
// new clip's own place worked back through the camera that will move it, so it is drawn where the pointer put it: its
// middle, and with `size` (a drawn shape) its size and turn as well, its scale left at its own. The very ops given
// where no camera will move it, or where they do not apply.
export function placedUnderCamera(doc: TimelineDoc, ops: OpInput[], frame: number, size: boolean): OpInput[] {
  const at = ops.findIndex((op) => op.op === "add_clip");
  const add = ops[at];
  if (!add || add.op !== "add_clip" || camerasAt(doc.tracks, frame).length === 0) return ops;
  let after: TimelineDoc;
  try {
    after = applyOps(doc, prepareOps(ops)).doc;
  } catch {
    return ops;
  }
  const trackAt = after.tracks.findIndex((track) => track.id === add.trackId);
  const clip = trackAt < 0 ? undefined : after.tracks[trackAt].clips.find((c) => c.id === add.clip.id);
  const lens = clip ? boardLenses(after, frame)(trackAt, clip) : null;
  const t = add.clip.transform;
  const middle = lens && unCamera(lens.matrix, { x: t.x * doc.width, y: t.y * doc.height });
  if (!lens || !middle) return ops;
  const transform = { ...t, x: round(middle.x / doc.width, 4), y: round(middle.y / doc.height, 4) };
  let placed = { ...add.clip, transform };
  if (size) {
    transform.rotation = round(t.rotation + lens.view.roll, 2);
    const zoom = lens.view.zoom ** lens.depth;
    if (placed.type === "shape") placed = { ...placed, width: round(Math.max(1, placed.width / zoom), 2), height: placed.height === 0 ? 0 : round(Math.max(1, placed.height / zoom), 2) };
  }
  return ops.map((op, i) => (i === at ? { ...add, clip: placed } : op));
}

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
