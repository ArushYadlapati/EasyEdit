import type { Ctx2D } from "@/lib/render/compositor";

export type Call = [name: string, ...args: unknown[]];

// The three ways a canvas makes a gradient.
const GRADIENT_MAKERS = new Set(["createRadialGradient", "createLinearGradient", "createConicGradient"]);

// A gradient as a fake context hands one out: it keeps the stops it is given, in the order they came, for a test to
// read (from the fillStyle or strokeStyle it was set as, say). The stops are not among the context's calls.
export type FakeGradient = { stops: [offset: number, color: string][]; addColorStop(offset: number, color: string): void };

// One function for every gradient, so two gradients with the same stops are equal to a test, and two drawings that
// each set one can be compared whole.
function addColorStop(this: FakeGradient, offset: number, color: string): void {
  this.stops.push([offset, color]);
}

function fakeGradient(): FakeGradient {
  return { stops: [], addColorStop };
}

// Records every method call and every property write. Text measures half its font size per character.
export function fakeCtx(): { ctx: Ctx2D; calls: Call[] } {
  const calls: Call[] = [];
  const props: Record<string, unknown> = { font: "10px sans-serif" };
  const ctx = new Proxy({}, {
    get(_target, key: string) {
      if (key === "measureText") return (s: string) => ({ width: (s.length * parseFloat(/([\d.]+)px/.exec(String(props.font))![1])) / 2 });
      if (key === "getTransform") return () => ({ a: props.scale ?? 1, b: 0, c: 0, d: props.scale ?? 1, e: 0, f: 0 });
      // A gradient that takes its stops; the call itself is recorded like any other.
      if (GRADIENT_MAKERS.has(key)) return (...args: unknown[]) => { calls.push([key, ...args]); return fakeGradient(); };
      if (key in props) return props[key];
      return (...args: unknown[]) => { calls.push([key, ...args]); };
    },
    set(_target, key: string, value: unknown) {
      props[key] = value;
      calls.push([`set ${key}`, value]);
      return true;
    },
  });
  return { ctx: ctx as unknown as Ctx2D, calls };
}
