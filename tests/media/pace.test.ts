import { describe, expect, it } from "vitest";
import { PACE_MS, pace } from "@/lib/media/pace";

// A clock moved by hand, and a count of the turns waited.
function clock() {
  const state = { at: 0, turns: 0 };
  return { state, now: () => state.at, turn: async () => void state.turns++ };
}

describe("a long job done in turns", () => {
  it("waits one turn of the event loop once it has worked for long enough, and not before", async () => {
    const c = clock();
    const breathe = pace(20, c);
    c.state.at = 19;
    await breathe();
    expect(c.state.turns).toBe(0);
    c.state.at = 20;
    await breathe();
    expect(c.state.turns).toBe(1);
  });
  it("counts the work from the end of its last wait", async () => {
    const c = clock();
    const breathe = pace(20, c);
    c.state.at = 25;
    await breathe();
    c.state.at = 40; // fifteen since the wait
    await breathe();
    expect(c.state.turns).toBe(1);
    c.state.at = 46;
    await breathe();
    expect(c.state.turns).toBe(2);
  });
  it("on the real clock, lets a timer that is due run in the middle of the work", async () => {
    const breathe = pace(0);
    let heard = false;
    setTimeout(() => (heard = true), 0);
    const worked = Date.now() + 5;
    while (Date.now() < worked); // the work: the timer comes due during it, and cannot run
    expect(heard).toBe(false);
    for (let i = 0; i < 3 && !heard; i++) await breathe();
    expect(heard).toBe(true);
    expect(PACE_MS).toBeLessThanOrEqual(32); // two screen frames at the most between turns
  });
});
