"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DISABLED, FADE, FOCUS_RING, cx } from "@/components/ui/cx";
import { addLight } from "@/lib/editor/actions";
import { FOLDED_LIGHTS } from "@/lib/editor/lights";
import { drawFrame, type Ctx2D } from "@/lib/render/compositor";
import { LIGHT_KINDS, lightName, newLightClip, type LightClip, type LightKind, type TimelineDoc } from "@/lib/timeline";
import { useEditor, useEditorStore } from "../context";
import { BuiltInSection } from "./built-in-section";

// The Built-in tab's lights: a tile for each kind of light, which adds one at the playhead as the search and the
// timeline's right-click do. The loud kinds (FOLDED_LIGHTS) wait behind More lights.
export function LightsList() {
  const [more, setMore] = useState(false);
  const first = LIGHT_KINDS.filter((kind) => !FOLDED_LIGHTS.includes(kind));
  return (
    <BuiltInSection title="Lights">
      <Tiles kinds={first} />
      {/* It changes nothing in the project, so it is not an edit control. */}
      <Button size="sm" variant="ghost" className="self-start" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? "Hide more lights" : "More lights"}
      </Button>
      {more && <Tiles kinds={FOLDED_LIGHTS} />}
      <p className="text-[13px] leading-5 text-ed-muted">Adds a light at the playhead, in front of the pictures. Set its colors, size and amount in Inspect.</p>
    </BuiltInSection>
  );
}

// As many tiles to a row as fit at 64 px or more each: two or three in the panel as it opens, one when it is dragged
// to its narrowest.
function Tiles({ kinds }: { kinds: readonly LightKind[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] gap-2">
      {kinds.map((kind) => (
        <LightTile key={kind} kind={kind} />
      ))}
    </div>
  );
}

// One kind of light: a small picture of it over its name.
function LightTile({ kind }: { kind: LightKind }) {
  const store = useEditorStore();
  const canEdit = useEditor((s) => s.canEdit);
  const picture = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = picture.current?.getContext("2d");
    if (ctx) drawSample(ctx, kind);
  }, [kind]);
  const name = lightName(kind);
  return (
    <button
      type="button"
      data-edit-control
      disabled={!canEdit}
      aria-label={`Add ${name.toLowerCase()}`}
      className={cx("flex min-w-0 flex-col gap-1 rounded-md border border-ed-line p-1 text-left enabled:hover:bg-ed-hover", FOCUS_RING, FADE, DISABLED)}
      onClick={() => addLight(store, kind)}
    >
      <canvas ref={picture} aria-hidden width={SAMPLE_PX.width} height={SAMPLE_PX.height} className="aspect-video w-full rounded-sm bg-ed-bg" />
      <span className="truncate text-xs leading-4 text-ed-text">{name}</span>
    </button>
  );
}

// A tile's picture is the light itself, drawn once by the code that draws the preview and the export: a made-up 16:9
// project holding only that light, at a moment well into its motion. It is drawn far smaller than a preview, so the
// small kinds are sized up and thickened to read at a glance; a light added from the tile starts at its usual size.
const SAMPLE_PX = { width: 320, height: 180 };
const SAMPLE_PROJECT = { width: 1280, height: 720, fps: 30 };
const SAMPLE_FRAME = 45;
const SAMPLE_SEED = 7;
const SAMPLE_LOOK: Partial<Record<LightKind, Partial<LightClip>>> = {
  dust: { size: 2.5, density: 0.8 },
  sparks: { size: 2.2, density: 0.7 },
  embers: { size: 2.2, density: 0.7 },
  snow: { size: 2, density: 0.5 },
  bokeh: { density: 0.6 },
};

function sampleDoc(kind: LightKind): TimelineDoc {
  const clip: LightClip = { id: "sample", ...newLightClip(kind, { start: 0, duration: SAMPLE_FRAME * 2, seed: SAMPLE_SEED }), ...SAMPLE_LOOK[kind] };
  return { schemaVersion: 1, format: "long_16x9", ...SAMPLE_PROJECT, tracks: [{ id: "lights", kind: "overlay", name: "Lights", muted: false, hidden: false, locked: false, clips: [clip] }] };
}

// The layer a sample's light adds up on. The tiles keep one of their own, so the preview's is never resized for them.
let sampleLayer: Ctx2D | null = null;
function layerFor(width: number, height: number): Ctx2D | null {
  if (typeof OffscreenCanvas === "undefined") return null;
  if (!sampleLayer || sampleLayer.canvas.width !== width || sampleLayer.canvas.height !== height) sampleLayer = new OffscreenCanvas(width, height).getContext("2d");
  return sampleLayer;
}

function drawSample(ctx: CanvasRenderingContext2D, kind: LightKind): void {
  const { width, height } = ctx.canvas;
  ctx.setTransform(width / SAMPLE_PROJECT.width, 0, 0, height / SAMPLE_PROJECT.height, 0, 0);
  drawFrame(ctx, sampleDoc(kind), SAMPLE_FRAME, { makeLayer: (w, h, use) => (use === "light" ? layerFor(w, h) : null), finish: null });
}
