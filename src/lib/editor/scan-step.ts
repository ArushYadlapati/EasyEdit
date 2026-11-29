// How far a long look at a video has come, for the jobs that read one through (Follow, Stick to the background,
// Stabilize, Reframe): its file is being fetched, or this share of the part wanted has been looked at, 0 to 1.
export type ScanStep = { stage: "reading" } | { stage: "looking"; share: number };

// The share of a stretch of a file that lies behind a moment of it.
export function scanShare(seconds: number, from: number, to: number): number {
  return to > from ? Math.min(1, Math.max(0, (seconds - from) / (to - from))) : 1;
}

// The whole percent shown for a step; null while the file is fetched.
export const scanPercent = (step: ScanStep): number | null => (step.stage === "reading" ? null : Math.floor(step.share * 100));

// What is said of it. looking: the job's own word for what it does ("Following", "Looking at the motion").
export function scanStatus(step: ScanStep, looking: string): string {
  return step.stage === "reading" ? "Reading the video…" : `${looking}: ${scanPercent(step)}%`;
}
