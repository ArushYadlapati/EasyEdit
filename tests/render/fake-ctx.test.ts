import { expect, it } from "vitest";
import { fakeCtx, type FakeGradient } from "./fake-ctx";

const stopsOf = (gradient: CanvasGradient) => (gradient as unknown as FakeGradient).stops;

it("a fake canvas makes a gradient of each kind: the making is recorded, and the gradient keeps its stops", () => {
  const { ctx, calls } = fakeCtx();
  const linear = ctx.createLinearGradient(0, 0, 100, 0);
  linear.addColorStop(0, "#ff0000");
  linear.addColorStop(1, "#0000ff");
  const conic = ctx.createConicGradient(0, 50, 50);
  conic.addColorStop(0.5, "#ffffff");
  const radial = ctx.createRadialGradient(0, 0, 1, 0, 0, 9);
  ctx.fillStyle = linear;
  // The stops are the gradient's own: they are not among the context's calls.
  expect(calls).toEqual([
    ["createLinearGradient", 0, 0, 100, 0],
    ["createConicGradient", 0, 50, 50],
    ["createRadialGradient", 0, 0, 1, 0, 0, 9],
    ["set fillStyle", linear],
  ]);
  expect(stopsOf(linear)).toEqual([[0, "#ff0000"], [1, "#0000ff"]]);
  expect(stopsOf(conic)).toEqual([[0.5, "#ffffff"]]);
  expect(stopsOf(radial)).toEqual([]);
});

it("two gradients with the same stops are equal, so two drawings that set one can be compared whole", () => {
  const drawn = (color: string) => {
    const { ctx, calls } = fakeCtx();
    const fill = ctx.createLinearGradient(0, 0, 100, 0);
    fill.addColorStop(0, color);
    ctx.fillStyle = fill;
    return calls;
  };
  expect(drawn("#ff0000")).toEqual(drawn("#ff0000"));
  expect(drawn("#ff0000")).not.toEqual(drawn("#0000ff"));
});
