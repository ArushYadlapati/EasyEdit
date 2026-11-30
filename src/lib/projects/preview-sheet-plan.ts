import { z } from "zod";

// A project's contact sheet: one JPEG of small frames from through the project, each with its time printed under it,
// drawn by an editor's browser and kept with the project so an AI agent can look at what it made. This file is what
// the browser, the server and the connector all read about it; nothing here needs a database or a page.

export const PREVIEW_SHEET_BYTES = 250 * 1024; // the sheet's JPEG, at most
export const PREVIEW_SHEET_FRAMES = 12; // frames on one sheet, at most
export const PREVIEW_SHEET_COLUMNS = 4; // frames in one row, at most

const Frame = z.number().int().min(0).max(2_147_483_647);

// Some of the sheet's frames, each one of its frames, in time order.
const someFrames = (plan: { frames: number[] }, list: number[] | undefined) =>
  (list ?? []).every((frame, i, all) => plan.frames.includes(frame) && (i === 0 || frame > all[i - 1]));
const OF_THE_SHEET = { message: "each a frame of the sheet, in time order" };

// What the sheet shows, kept beside it. fps: the project's frame rate when it was drawn, so a frame's time can be said
// in seconds even after the rate changes. columns: frames in a row. frames: the frame each tile shows, in the order
// the tiles read, left to right and top to bottom, earliest first. markers: those of them that were taken because a
// marker sits there. stills: those where a picture is its file's library still instead of that moment, because the
// moment could not be read or decoded or the file has no copy the browser plays. missing: those where a clip is drawn
// as a plain labelled block, its media removed, not found or with nothing to show. Absent: none, as in a plan kept
// before these were.
export const PreviewSheetPlan = z
  .strictObject({
    fps: z.number().int().min(1).max(240),
    columns: z.number().int().min(1).max(PREVIEW_SHEET_COLUMNS),
    frames: z.array(Frame).min(1).max(PREVIEW_SHEET_FRAMES),
    markers: z.array(Frame).max(PREVIEW_SHEET_FRAMES),
    stills: z.array(Frame).max(PREVIEW_SHEET_FRAMES).optional(),
    missing: z.array(Frame).max(PREVIEW_SHEET_FRAMES).optional(),
  })
  .refine((plan) => plan.frames.every((frame, i) => i === 0 || frame > plan.frames[i - 1]), { message: "in time order, each frame once", path: ["frames"] })
  .refine((plan) => plan.columns <= plan.frames.length, { message: "more columns than frames", path: ["columns"] })
  .refine((plan) => someFrames(plan, plan.markers), { ...OF_THE_SHEET, path: ["markers"] })
  .refine((plan) => someFrames(plan, plan.stills), { ...OF_THE_SHEET, path: ["stills"] })
  .refine((plan) => someFrames(plan, plan.missing), { ...OF_THE_SHEET, path: ["missing"] });
export type PreviewSheetPlan = z.infer<typeof PreviewSheetPlan>;
