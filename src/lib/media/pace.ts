// A long job done in turns. Reading a video through on the page keeps the page's one thread busy; a job that never
// lets go of it leaves a press on Cancel unheard and its own progress undrawn until it is over. So after each piece
// of work the job asks to breathe: once it has worked for about `every` thousandths of a second it waits one turn of
// the event loop, and otherwise carries straight on. Pure but for the clock.

export const PACE_MS = 24; // the longest a job works before it lets the page have a turn

export type Pace = () => Promise<void>;
export type PaceClock = { now(): number; turn(): Promise<void> };

// One turn of the event loop. Where the browser has a way to step aside that comes straight back, it is used: a
// timer may be held back four thousandths of a second each time, which adds up over a long video.
const CLOCK: PaceClock = {
  now: () => performance.now(),
  turn: () => {
    const queue = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
    return typeof queue?.yield === "function" ? queue.yield() : new Promise<void>((done) => setTimeout(done, 0));
  },
};

export function pace(every = PACE_MS, clock: PaceClock = CLOCK): Pace {
  let since = clock.now();
  return async () => {
    if (clock.now() - since < every) return;
    await clock.turn();
    since = clock.now();
  };
}
