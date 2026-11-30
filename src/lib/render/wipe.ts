import type { Ctx2D } from "./compositor";
import { VECTORS, type Wipe } from "./effects";

// How solid the clip is across a wipe's soft band, at five places from its see-through end to its solid one: an
// S-shaped rise, which reads as a soft edge where an even ramp shows a line at each end of the band.
const BAND_STOPS = [0, 0.25, 0.5, 0.75, 1];
const smooth = (t: number) => t * t * (3 - 2 * t);
const within = (n: number) => Math.min(1, Math.max(0, n));
const solid = (alpha: number) => `rgba(0,0,0,${Number(alpha.toFixed(4))})`;

// A clip already painted on a layer, cut to what a wipe or an iris has let in of it so far. The layer stands as the
// frame does, in project pixels, so the cut lies over the frame wherever the clip sits. What is kept or taken away is
// a gradient's solid part, the band it fades across being the soft edge; that is one fill, and needs no canvas filter.
// The fill runs a whole frame past the frame on every side, so no sliver at the canvas's edge is missed.
// scale: canvas pixels to a project pixel. An edge is never thinner than one canvas pixel, which keeps a hard one
// clean at any size and an iris's circle from showing steps.
export function cutToWipe(layer: Ctx2D, doc: { width: number; height: number }, wipe: Wipe, scale: number): void {
  const { width, height } = doc;
  const least = 1 / scale;
  if (wipe.shape === "edge") {
    // In, what is behind the edge is kept. Out, it is what the edge has taken away.
    layer.globalCompositeOperation = wipe.ahead ? "destination-out" : "destination-in";
    const [vx, vy] = VECTORS[wipe.direction];
    const extent = vx !== 0 ? width : height;
    const band = Math.max(wipe.softness * extent, least);
    // The band's leading end starts on the side the edge comes from and ends one band past the far side, so nothing
    // of the clip shows before it starts and all of it once it is done.
    const travelled = wipe.along * (extent + band);
    const frontX = (vx < 0 ? width : 0) + vx * travelled;
    const frontY = (vy < 0 ? height : 0) + vy * travelled;
    // From nothing at the front to all of the clip one band behind it.
    const ramp = layer.createLinearGradient(frontX, frontY, frontX - vx * band, frontY - vy * band);
    for (const t of BAND_STOPS) ramp.addColorStop(t, solid(smooth(t)));
    layer.fillStyle = ramp;
  } else {
    layer.globalCompositeOperation = "destination-in";
    const reach = Math.hypot(width, height) / 2;
    const band = Math.max(wipe.softness * reach, least);
    // Open, the circle's solid part reaches the frame's corners, its band lying past them.
    const outer = wipe.open * (reach + band);
    if (outer <= 0) {
      // Shut: nothing of the clip is kept. A circle of no size would draw nothing, and so cut nothing.
      layer.fillStyle = solid(0);
    } else {
      // Solid inside the band, nothing past its outer end. A circle still smaller than its band has no solid part
      // yet: its middle is as far into the band as the circle has opened.
      const inner = Math.max(0, outer - band);
      const ring = layer.createRadialGradient(width / 2, height / 2, inner, width / 2, height / 2, outer);
      for (const t of BAND_STOPS) ring.addColorStop(t, solid(smooth(within(((outer - inner) * (1 - t)) / band))));
      layer.fillStyle = ring;
    }
  }
  layer.fillRect(-width, -height, 3 * width, 3 * height);
}
