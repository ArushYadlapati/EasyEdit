// A long job done in turns. Reading a video through on the page keeps the page's one thread busy; a job that never
// lets go of it leaves a press on Cancel unheard and its own progress undrawn until it is over. So after each piece
// of work the job asks to breathe: once it has worked for about `every` thousandths of a second it waits one turn of
// the event loop, and otherwise carries straight on. Pure but for the clock.

export const PACE_MS = 12; // the longest a job works, but for the piece in hand, before it lets the page have a turn

export type Pace = () => Promise<void>;
export type PaceClock = { now(): number; turn(): Promise<void> };

// One turn of the event loop: a message to itself, which waits its turn behind whatever else is due (a press, a
// timer, a drawing of the page) and no longer. A timer would do, but a browser holds a timer back four thousandths
// of a second each time, which adds up over a long video. (The browser's own way to step aside, scheduler.yield,
// comes back ahead of timers: measured in Edge, the page's timers then ran 90 ms late for as long as the job ran.)
const CLOCK: PaceClock = {
  now: () => performance.now(),
  turn: () =>
    new Promise<void>((done) => {
      if (typeof MessageChannel === "undefined") return void setTimeout(done, 0);
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        done();
      };
      channel.port2.postMessage(null);
    }),
};

export function pace(every = PACE_MS, clock: PaceClock = CLOCK): Pace {
  let since = clock.now();
  return async () => {
    if (clock.now() - since < every) return;
    await clock.turn();
    since = clock.now();
  };
}
