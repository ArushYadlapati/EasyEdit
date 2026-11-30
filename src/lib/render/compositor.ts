import { captionsShow } from "@/lib/captions/cues";
import { graphemes } from "@/lib/text";
import { drawCaptions } from "./captions";
import { drawShape } from "./shapes";
import { drawLight } from "./lights";
import type { AdjustmentClip, CameraClip, Clip, Crop, Grade, LightClip, Mask, MediaClip, NestClip, TextClip, TextSpan, TimelineDoc, Track, Transform } from "@/lib/timeline";
import { cameraMatrix, cameraOver, cameraView, camerasAt, depthOf, takesDepth, throughCamera } from "@/lib/timeline/camera";
import { nestFrame, nestTracks } from "@/lib/timeline/nest";
import { shapeBox } from "@/lib/timeline/shapes";
import { moveAt } from "@/lib/media/steady";
import { adjustAt, effectiveTransform, maskAt, textAt, tiltAt, widestSpacing } from "@/lib/timeline/keyframes";
import { sourceFrameAt } from "@/lib/timeline/time-map";
import { slowAt } from "@/lib/timeline/speed";
import { isCropped, stretchOf } from "@/lib/timeline/presets";
import { STYLE_KEYS, TONE_KEYS, type FullAdjust } from "@/lib/timeline/adjust";
import { adjustFilter, compositeOf, needsLayer, temperatureColor } from "./adjust";
import { affineThrough, applyTo, invert, multiply, placement, toward, type Matrix } from "./affine";
import { glowSpill } from "@/lib/color/glow";
import { zoomSpill } from "@/lib/color/smear";
import { STYLE_OFF, createFinisher, type FinishPass, type Finisher } from "./finish-gl";
import { project, tiltMatrix, tiltWarp, type Axes } from "./tilt";
import { bakeGrade } from "./grade";
import { keyOut, type ChromaKey } from "./chroma";
import { FROM_BEFORE, GLOW_WIDE, SHINE_BLOOM, SHINE_DEFAULTS, clipLook, effectWindows, moveShutter, glowLayers, pushMoves, pushSeam, shineShade, tailLook, tailShutter, transformAt, unitState, type Build, type ShineLook, type Smear, type UnitState, type Wipe } from "./effects";
import { glowPasses, hasBackground, hasGlow, hasGradient, hasOutline, hasShadow, textExtras } from "@/lib/timeline/text-style";
import { cutToWipe } from "./wipe";
import { TEXT_BOX_WIDTH, alignShift, fixedLines, gradientBox, gradientLine, layoutText, letterSpacingOf, lettersWidth, lineHeightOf, linesRect, shineLine, spanRuns, textFont, textRect, type LineReach, type LocalRect, type StyledMeasure, type TextLine } from "./text-layout";
import { unitPieces, type TextPiece } from "./text-units";

export type { LocalRect };

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
// A clip's picture at one frame. next: for smooth slow motion, the frame of the file that follows this one, the same
// size, and how far the moment drawn is from this one to it (0 this one, 1 the next): on a frame where the clip plays
// slower than recorded the two are mixed before anything else is done to the picture. Left out, or on any other
// frame, the picture is drawn as it is.
export type ResolvedSource = { image: CanvasImageSource; width: number; height: number; next?: { image: CanvasImageSource; mix: number } };
export type LayerUse = "tone" | "finish" | "under" | "mask" | "nest" | "motion" | "motion-spread" | "light" | "blur" | "wipe" | "seam" | "text" | "tilt";
export type DrawOptions = {
  // The seam where media plugs in. clip: the video or image clip being drawn. frame: the timeline frame being drawn.
  resolveSource?: (clip: MediaClip, frame: number) => ResolvedSource | null;
  // What a clip with no picture says in its placeholder. Default: "Video" or "Image".
  placeholderLabel?: (clip: MediaClip) => string;
  resolveFont?: (family: string) => string; // a document font name to a CSS font-family list
  // A clip left out: the preview's in-place text box shows that text instead. Never set for an export.
  hideClipId?: string;
  // A caption line left out (cueKeyText), which the preview's in-place caption box shows instead. Never set for an export.
  hideCue?: string;
  // A context on a canvas of this size for a picture that is finished on its own before it joins the frame, the
  // same one each time for the same use: "tone" for a picture being warmed, cooled or vignetted, "finish" for one on
  // its way to the graphics card, "under" for the copy of the frame an adjustment layer works on, "mask" for a
  // picture being cut to its mask, "nest" for a nest's clips drawn together before the nest is placed, "motion" for a
  // whipping clip drawn on its own before it is smeared along its move, "motion-spread" for the other half of each
  // step of that smear (a clip with motion blur uses the same two: one to draw it on, one to add up its copies),
  // "light" for a light clip's glows and motes adding up before they join the frame as one picture, "blur" for a
  // clip drawn whole before a transition blurs it, "wipe" for one drawn whole before a wipe or an iris cuts it,
  // "seam" for a see-through or blended clip being pushed out, drawn with the floor laid under the line where the
  // clip pushing in meets it, "text" for a text whose glow, shine, outline or shadow has to join the frame as one
  // picture with its letters, and "tilt" for a clip painted flat before the graphics card turns it in depth. Default:
  // an OffscreenCanvas; null where there is none.
  makeLayer?: (width: number, height: number, use: LayerUse) => Ctx2D | null;
  // What grades a picture and draws its stylised effects (finish-gl.ts). Default: one on the graphics card, shared;
  // null draws every picture without them.
  finish?: Finisher | null;
  // The same for a picture whose key colour is being taken out: a context on a canvas of the picture's own size.
  makeKeyLayer?: (width: number, height: number) => Ctx2D | null;
  // And for a picture mixed from two frames of its file (smooth slow motion), on a canvas apart from that one, since
  // a mixed picture may be keyed next.
  makeBlendLayer?: (width: number, height: number) => Ctx2D | null;
};

// Repeats the --ed-clip-video and --ed-clip-image colors from src/app/globals.css, because a worker cannot read CSS variables.
export const PLACEHOLDER_FILL = { video: "#2c3d5c", image: "#3b3160" } as const;

export function defaultResolveFont(family: string): string {
  return `"${family}", sans-serif`;
}

export function activeClips(doc: TimelineDoc, frame: number): { track: Track; clip: Clip }[] {
  const active: { track: Track; clip: Clip }[] = [];
  for (const track of doc.tracks) {
    if (track.hidden) continue;
    for (const clip of track.clips) {
      // Sound has no picture, and an adjustment layer has none of its own: drawFrame works it in by itself. Captions
      // are drawn from their lines (drawCaptions), at their track's place. A camera draws nothing: it moves what is
      // under it (drawTracks).
      if (clip.type === "audio" || clip.type === "adjustment" || clip.type === "caption" || clip.type === "camera" || (clip.type === "placeholder" && clip.accepts === "audio")) continue;
      if (clip.start <= frame && frame < clip.start + clip.duration) active.push({ track, clip });
    }
  }
  return active;
}

// The adjustment layers on at a frame, in track order: each changes what the tracks before its own have drawn.
export function adjustmentsAt(doc: TimelineDoc, frame: number): { track: Track; clip: AdjustmentClip }[] {
  const on: { track: Track; clip: AdjustmentClip }[] = [];
  for (const track of doc.tracks) {
    if (track.hidden) continue;
    for (const clip of track.clips) {
      if (clip.type === "adjustment" && clip.start <= frame && frame < clip.start + clip.duration) on.push({ track, clip });
    }
  }
  return on;
}

// tail: an outgoing clip drawn on past its cut, under the clip that blends in over it, which is `into`.
export type DrawnClip = { track: Track; clip: Clip; tail: boolean; into?: Clip };

// A crossfade is the plainest of the ways in that blend from the clip before (FROM_BEFORE, in effects.ts), and what
// follows is named for it; all of it holds for every one of those kinds.

// The clip a crossfade blends from: the one on the same track that ends exactly where this one starts. An empty slot
// and a camera have no picture to blend from, and a light is not one to carry on under another clip, so a crossfade
// after any of them plays as if nothing came before it.
export function crossfadeFrom(track: Track, clip: Clip): Clip | null {
  if (clip.type !== "video" && clip.type !== "image") return null;
  if (!clip.transitionIn || !FROM_BEFORE.has(clip.transitionIn.kind)) return null;
  return track.clips.find((c) => c.type !== "audio" && c.type !== "placeholder" && c.type !== "light" && c.type !== "camera" && c.start + c.duration === clip.start) ?? null;
}

// A crossfade owns its cut: the outgoing clip draws whole up to it and on under the incoming one. Its own
// out-transition would fade or dip it to nothing and then have it pop back at full alpha in its tail. So a clip that
// the next one crossfades in from draws as if it had no out-transition. Everything that times a crossfade or draws a
// clip reads the clip as drawn, so the incoming clip's window and its outgoing clip's tail always match.
// A nest plays on under the cut only where its own timeline goes on past its end (a nest trimmed at its end); one
// that has played to the end of its timeline has nothing to show there, so it keeps its way out and still fades. A
// shape and a text always have something to show, so each plays on as a video does, without its way out (a text's is
// its animation out).
export function asDrawn(track: Track, clip: Clip): Clip {
  if (clip.type === "shape" && clip.transitionOut && crossfadeInto(track, clip)) return { ...clip, transitionOut: null };
  if (clip.type === "text" && clip.animationOut && crossfadeInto(track, clip)) return { ...clip, animationOut: null };
  if ((clip.type !== "video" && clip.type !== "image" && clip.type !== "nest") || !clip.transitionOut) return clip;
  const into = crossfadeInto(track, clip);
  if (!into || (clip.type === "nest" && !playsOnPast(clip, crossfadeFrames(track, into)))) return clip;
  return { ...clip, transitionOut: null };
}

// Whether something of a nest's own timeline is drawn in the `frames` after the part the nest plays: a clip with a
// picture of its own (not sound, an adjustment layer or a camera, which draw nothing by themselves).
function playsOnPast(nest: NestClip, frames: number): boolean {
  const end = nest.in + nest.duration;
  const draws = (c: NestClip["tracks"][number]["clips"][number]) => c.type !== "audio" && c.type !== "adjustment" && c.type !== "camera";
  return nest.tracks.some((track) => !track.hidden && track.clips.some((c) => draws(c) && c.start < end + frames && c.start + c.duration > end));
}

// How many frames this clip crossfades in over its outgoing clip, as it draws: 0 with no crossfade, no clip to blend
// from, or a clip too short to hold any of it.
export function crossfadeFrames(track: Track, clip: Clip): number {
  if (!crossfadeFrom(track, clip)) return 0;
  return effectWindows(asDrawn(track, clip)).inFrames;
}

// The outgoing clip drawn under this one at a frame, while its crossfade runs; null outside it.
export function tailAt(track: Track, clip: Clip, frame: number): Clip | null {
  if (frame < clip.start || frame - clip.start >= crossfadeFrames(track, clip)) return null;
  return crossfadeFrom(track, clip);
}

// The clip that crossfades in from this one: the one on the same track that starts where it ends, if its crossfade has
// any frames. A crossfade with none leaves the cut, and this clip's own out-transition, as they are.
export function crossfadeInto(track: Track, clip: Clip): Clip | null {
  const end = clip.start + clip.duration;
  const next = track.clips.find((c) => c.start === end && crossfadeFrom(track, c) === clip);
  return next && crossfadeFrames(track, next) > 0 ? next : null;
}

// What is drawn at a frame, back to front: the clips under it, each crossfade's outgoing clip right before the clip
// fading in over it. An empty slot draws nothing (the editor outlines it), so it is never in the list.
export function drawnClips(doc: TimelineDoc, frame: number): DrawnClip[] {
  const drawn: DrawnClip[] = [];
  for (const { track, clip } of activeClips(doc, frame)) {
    if (clip.type === "placeholder") continue;
    const from = tailAt(track, clip, frame);
    if (from) drawn.push({ track, clip: from, tail: true, into: clip });
    drawn.push({ track, clip, tail: false });
  }
  return drawn;
}

export function fitRect(srcW: number, srcH: number, dstW: number, dstH: number, fit: "cover" | "contain"): { width: number; height: number } {
  const ratio = fit === "cover" ? Math.max(dstW / srcW, dstH / srcH) : Math.min(dstW / srcW, dstH / srcH);
  return { width: srcW * ratio, height: srcH * ratio };
}

// The size a video or image is drawn at before scale, stretch and rotation: fitted to the frame, or the whole frame for a placeholder.
export function mediaSize(
  doc: { width: number; height: number },
  clip: MediaClip,
  source: { width: number; height: number } | null,
): { width: number; height: number } {
  if (!hasPicture(source)) return { width: doc.width, height: doc.height };
  return fitRect(source.width, source.height, doc.width, doc.height, clip.transform.fit);
}

// A source with no size (a video before its metadata, or with no video track) draws a placeholder.
function hasPicture<T extends { width: number; height: number }>(source: T | null | undefined): source is T {
  return !!source && source.width > 0 && source.height > 0;
}

// What is left of a box once each side's share of its width or height is cut away.
export function cropRect(rect: LocalRect, crop: Crop | undefined): LocalRect {
  if (!crop) return { ...rect };
  const w = rect.right - rect.left;
  const h = rect.bottom - rect.top;
  return { left: rect.left + crop.left * w, top: rect.top + crop.top * h, right: rect.right - crop.right * w, bottom: rect.bottom - crop.bottom * h };
}

const centred = ({ width, height }: { width: number; height: number }): LocalRect => ({ left: -width / 2, top: -height / 2, right: width / 2, bottom: height / 2 });

// reveal: how many of the text's graphemes are drawn (null, all). litWord: which of its words is drawn in litColor.
// build: the animation that is moving the text's pieces on their own at this frame; absent, the text is drawn whole.
// shine: the band of light crossing its letters at this frame; absent, none is.
type TextLook = { reveal: number | null; litWord: number | null; litColor: string | null; build?: Build; shine?: ShineLook };
const PLAIN_TEXT: TextLook = { reveal: null, litWord: null, litColor: null };

// What a text's letters are filled with: its one colour, or its gradient.
type Fill = string | CanvasGradient;

type Placed = { g: string; at: number; word: number };

// Each line's graphemes, with where each sits in the clip's text and which of its words it is in (−1 for a space).
// Lines leave out only the spaces and breaks they wrap at, so each line grapheme is the next equal one in the text,
// and a word cut across two lines stays one word. A wrap can split a cluster (a space with a combining mark), leaving
// a grapheme the text does not have on its own: it is drawn with the word around it, and the search stays put, so
// the graphemes after it are still found.
function placeGraphemes(text: string, lines: TextLine[]): Placed[][] {
  const all = graphemes(text);
  const wordOf: number[] = [];
  let word = -1;
  let inWord = false;
  for (const g of all) {
    const space = /^\s+$/.test(g);
    if (!space && !inWord) word++;
    inWord = !space;
    wordOf.push(space ? -1 : word);
  }
  let i = 0;
  let lastWord = -1; // the word of the last grapheme placed that was in one
  return lines.map((line) =>
    graphemes(line.text).map((g) => {
      let j = i;
      while (j < all.length && all[j] !== g) j++;
      if (j === all.length) {
        const at = Math.max(0, Math.min(i, all.length - 1));
        const word = wordOf[at] !== undefined && wordOf[at] !== -1 ? wordOf[at] : lastWord;
        return { g, at, word };
      }
      i = j + 1;
      if (wordOf[j] !== -1) lastWord = wordOf[j];
      return { g, at: j, word: wordOf[j] };
    }),
  );
}

// Draws a typed-in prefix or one word at a time. Each piece is drawn left-aligned from where the whole line starts,
// so it lands where it sits in the line, whatever the line's alignment.
// fill: what the letters are filled with, which is set already. outline: the pieces' outlines are drawn, not the
// pieces, so every outline can go under every letter.
function drawTextPieces(ctx: Ctx2D, clip: TextClip, lines: TextLine[], look: TextLook, measure: (s: string) => number, fill: Fill, outline = false): void {
  const { align } = clip.style;
  ctx.textAlign = "left";
  let style = fill;
  const placed = placeGraphemes(clip.text, lines);
  lines.forEach((line, n) => {
    const width = measure(line.text);
    const left = align === "left" ? line.x : align === "right" ? line.x - width : line.x - width / 2;
    const shown = look.reveal === null ? placed[n] : placed[n].filter((p) => p.at < look.reveal!);
    if (shown.length === 0) return;
    const text = shown.map((p) => p.g).join("");
    if (outline) {
      ctx.strokeText(text, left, line.y);
      return;
    }
    if (clip.style.underline) underline(ctx, clip, left, line.y, lettersWidth(clip.style, text, measure(text)));
    if (look.litWord === null) {
      ctx.fillText(text, left, line.y);
      return;
    }
    let i = 0;
    while (i < shown.length) {
      if (shown[i].word === -1) {
        i++;
        continue;
      }
      let j = i;
      while (j < shown.length && shown[j].word === shown[i].word) j++;
      const want = shown[i].word === look.litWord ? (look.litColor ?? fill) : fill;
      if (want !== style) {
        ctx.fillStyle = want;
        style = want;
      }
      const before = shown.slice(0, i).map((p) => p.g).join("");
      ctx.fillText(shown.slice(i, j).map((p) => p.g).join(""), left + measure(before), line.y);
      i = j;
    }
  });
}

// A text with styled spans, drawn stretch by stretch: each in its own font and colour, from where the one before it
// ended. A typed-in reveal shows only the characters reached so far, and a lit word takes its colour over its span's.
// fill: what a stretch with no colour of its own is filled with. outline: the stretches' outlines are drawn, not the
// stretches. over: one fill for every stretch, whatever its own colour or a lit word's. It leaves the font, fill and
// alignment as the clip's own, for whatever is drawn next.
function drawStyledLines(ctx: Ctx2D, clip: TextClip, lines: TextLine[], look: TextLook, fontOf: (span: TextSpan | null) => string, fill: Fill, outline: boolean, over: Fill | null = null): void {
  const { align } = clip.style;
  const measure = (s: string) => ctx.measureText(s).width;
  ctx.textAlign = "left";
  for (const line of lines) {
    const cells = line.cells ?? [];
    const width = line.width ?? 0;
    let x = align === "left" ? line.x : align === "right" ? line.x - width : line.x - width / 2;
    for (const run of spanRuns(cells)) {
      ctx.font = fontOf(run.span);
      const whole = run.cells.map((cell) => cell.g).join("");
      const shown = look.reveal === null ? run.cells : run.cells.filter((cell) => cell.at < look.reveal!);
      if (shown.length > 0) {
        const text = shown.map((cell) => cell.g).join("");
        const own = over ?? run.span?.color ?? fill;
        if (outline) ctx.strokeText(text, x, line.y);
        else {
          ctx.fillStyle = own;
          if (run.span?.underline ?? clip.style.underline) underline(ctx, clip, x, line.y, lettersWidth(clip.style, text, measure(text)));
          if (look.litWord === null) ctx.fillText(text, x, line.y);
          else {
            // Word by word, so the lit one can take its colour.
            let i = 0;
            while (i < shown.length) {
              let j = i + 1;
              while (j < shown.length && shown[j].word === shown[i].word) j++;
              ctx.fillStyle = over === null && shown[i].word !== -1 && shown[i].word === look.litWord ? (look.litColor ?? own) : own;
              ctx.fillText(shown.slice(i, j).map((cell) => cell.g).join(""), x + measure(shown.slice(0, i).map((cell) => cell.g).join("")), line.y);
              i = j;
            }
          }
        }
      }
      x += measure(whole);
    }
  }
  ctx.font = fontOf(null);
  ctx.fillStyle = over ?? fill;
  ctx.textAlign = align;
}

// A text's pieces while it is being built or taken apart, and how each unit of them stands (null: at rest).
// alpha: the opacity the text is drawn at, which a piece's own is a share of.
type UnitPlan = { pieces: TextPiece[]; states: (UnitState | null)[]; alpha: number };

// What those pieces are drawn with. fill: the text's own colour or gradient. lit: the colour of a lit word. over: one
// fill that takes the place of every colour, a span's and a lit word's too. fontOf: a styled stretch's font, for a
// text that has styled spans. k: canvas pixels to a project pixel, which a blur is measured in. box: the letters' box
// at rest, given for a pass that casts a light, and reach: how far past it, in the clip's pixels, the letters' ink and
// outline may go.
type UnitPaint = { fill: Fill; lit: string | null; over: Fill | null; fontOf: ((span: TextSpan | null) => string) | null; k: number; box: LocalRect | null; reach: number };

// One of the passes a text's look is laid down in. outline: the pieces' outlines are drawn, not the pieces. cast: the
// sideways offset, in canvas pixels, of the light the pass casts from them (a glow's or a shadow's, which is set on
// the canvas); null when it casts none. last: no pass after it fills the letters (or strokes their outlines) again.
type UnitPass = { outline: boolean; cast: number | null; last: boolean };

// How far right, in canvas pixels, a piece standing where the context stands now must be drawn to be wholly off the
// canvas, so that only its shadow, brought back by as much, is seen. box: what it covers in the clip's pixels; reach:
// how far past that it may be seen, in canvas pixels (a blur's spread).
function offCanvas(ctx: Ctx2D, m: DOMMatrix, box: LocalRect, reach: number): number {
  const xs = [box.left, box.right].flatMap((x) => [box.top, box.bottom].map((y) => m.a * x + m.c * y + m.e));
  const width = ctx.canvas?.width;
  return Math.ceil(Math.max(0, (typeof width === "number" ? width : 0) - Math.min(...xs)) + reach);
}

// A piece moved to where its state puts it: shifted, and turned and scaled about its own middle (cx, cy). What is
// drawn after it is drawn where it rests, so a gradient across the text travels with the piece.
function placeUnit(ctx: Ctx2D, state: UnitState, cx: number, cy: number): void {
  if (state.rotation === 0 && state.scale === 1) {
    if (state.dx !== 0 || state.dy !== 0) ctx.translate(state.dx, state.dy);
    return;
  }
  ctx.translate(cx + state.dx, cy + state.dy);
  if (state.rotation !== 0) ctx.rotate((state.rotation * Math.PI) / 180);
  if (state.scale !== 1) ctx.scale(state.scale, state.scale);
  ctx.translate(-cx, -cy);
}

// A blur of so many project pixels as a canvas filter, which counts in canvas pixels. A canvas without filters (some
// browsers have none) draws the piece sharp.
const blurFilter = (blur: number, k: number) => `blur(${Math.round(blur * k * 100) / 100}px)`;

// A text drawn piece by piece while an animation builds it or takes it apart: each line, word or letter where its own
// share of the animation has brought it. A piece at rest is drawn as it is; one that is fully see-through or scaled
// to nothing is left out. pass.outline: the pieces' outlines are drawn, not the pieces, each moved as its piece is, so
// every outline can go under every letter. It expects the fill to be set (paint.over, else paint.fill) and leaves the
// font, fill and alignment as the clip's own.
// A look of several passes fills every letter once in each, which at rest is one solid letter. A piece below its full
// opacity is filled only in the last of them, so it is as see-through as it should be and not one coat over another;
// in each pass before that it only casts the pass's light, at its own opacity, drawn off the canvas with the shadow
// brought back, so its glow and shadow are laid down as at rest and fade with it.
function drawTextUnits(ctx: Ctx2D, clip: TextClip, plan: UnitPlan, paint: UnitPaint, pass: UnitPass): void {
  const { outline } = pass;
  const { pieces, states, alpha } = plan;
  const base = paint.over ?? paint.fill;
  const ownFont = paint.fontOf ? paint.fontOf(null) : null;
  let font = ownFont;
  let filled = base;
  // What a piece is filled with.
  const paintOf = (piece: TextPiece): Fill => {
    const own = piece.span?.color ?? paint.fill;
    return paint.over ?? (piece.lit ? (paint.lit ?? own) : own);
  };
  const underlined = (piece: TextPiece) => piece.span?.underline ?? clip.style.underline ?? false;
  const stateOf = (piece: TextPiece) => states[piece.unit] ?? null;
  // Whether two pieces stand alike: both at rest, of one unit, or moved by the same shift, opacity and blur with no
  // turn and no scale (which each piece takes about its own middle).
  const alike = (a: UnitState | null, b: UnitState | null) =>
    a === b || (a !== null && b !== null && a.scale === 1 && b.scale === 1 && a.rotation === 0 && b.rotation === 0 && a.dx === b.dx && a.dy === b.dy && a.alpha === b.alpha && a.blur === b.blur);
  // Pieces that stand alike side by side in one run share one underline, drawn with the first of them, so the line
  // under a finished stretch is the unbroken line the text has at rest, and letters fading together show no joins
  // in theirs. done: the pieces whose underline is drawn already.
  let done = -1;
  ctx.textAlign = "left";
  let i = 0;
  while (i < pieces.length) {
    let j = i + 1;
    while (j < pieces.length && pieces[j].group === pieces[i].group) j++;
    const state = states[pieces[i].unit] ?? null;
    if (state && (state.alpha <= 0 || state.scale <= 0)) {
      i = j;
      continue;
    }
    const kept = { font, filled };
    // The pieces from i to j, as they stand now.
    const group = () => {
      for (let n = i; n < j; n++) {
        const piece = pieces[n];
        if (paint.fontOf) {
          const want = paint.fontOf(piece.span);
          if (want !== font) {
            ctx.font = want;
            font = want;
          }
        }
        if (outline) {
          ctx.strokeText(piece.text, piece.x, piece.y);
          continue;
        }
        const want = paintOf(piece);
        if (want !== filled) {
          ctx.fillStyle = want;
          filled = want;
        }
        if (underlined(piece) && n > done) {
          let last = n;
          while (last + 1 < pieces.length && pieces[last + 1].run === piece.run && alike(stateOf(pieces[last + 1]), state) && paintOf(pieces[last + 1]) === want) last++;
          underline(ctx, clip, piece.underX, piece.y, pieces[last].underX + pieces[last].under - piece.underX);
          done = last;
        }
        ctx.fillText(piece.text, piece.x, piece.y);
      }
    };
    // A piece below its full opacity, in a pass before the last: it only casts the pass's light, or, in a pass that
    // casts none, waits for the last.
    const early = state !== null && state.alpha < 1 && !pass.last;
    if (early && (pass.cast === null || paint.box === null)) {
      i = j;
      continue;
    }
    if (state) {
      ctx.save();
      placeUnit(ctx, state, pieces[i].cx, pieces[i].cy);
      if (state.alpha < 1) ctx.globalAlpha = alpha * state.alpha;
      if (state.blur > 0) ctx.filter = blurFilter(state.blur, paint.k);
      if (early) {
        // The light alone: the piece is drawn off the canvas, and its shadow is brought back to where it stands.
        const m = ctx.getTransform();
        const r = paint.reach;
        const rest = paint.box!;
        const box = { left: rest.left - r, top: rest.top - r, right: rest.right + r, bottom: rest.bottom + r };
        const away = offCanvas(ctx, m, box, state.blur * paint.k * 3 + 8);
        ctx.setTransform(m.a, m.b, m.c, m.d, m.e + away, m.f);
        ctx.shadowOffsetX = pass.cast! - away;
      }
    }
    group();
    if (state) {
      // The piece's place, opacity, blur, font and colour all go back with this.
      ctx.restore();
      font = kept.font;
      filled = kept.filled;
    }
    i = j;
  }
  if (ownFont !== null && font !== ownFont) ctx.font = ownFont;
  if (filled !== base) ctx.fillStyle = base;
  ctx.textAlign = clip.style.align;
}

// The line under underlined text: a tenth of the font size below the letters' feet, a fourteenth of it thick.
function underline(ctx: Ctx2D, clip: TextClip, left: number, y: number, width: number): void {
  const { fontSize } = clip.style;
  ctx.fillRect(left, y + fontSize * 0.42, width, Math.max(1, fontSize / 14));
}

// A #rrggbb colour at an opacity, as a canvas colour.
function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

// How far a line's letters reach above and below its middle on this canvas, in the font and baseline set on it now.
// Null on a canvas that does not measure ink.
function inkReach(ctx: Ctx2D): LineReach {
  return (text) => {
    const m = ctx.measureText(text);
    return Number.isFinite(m.actualBoundingBoxAscent) && Number.isFinite(m.actualBoundingBoxDescent) ? { up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent } : null;
  };
}

// A text's gradient: from its colour at one end of the line across its letters to its second colour at the other.
// shift: how far right the letters are drawn from where they were laid out (a gradient stands where the drawing does
// when it is used, so it is moved back to stay on them). A colour the canvas cannot read leaves the one colour.
function gradientFill(ctx: Ctx2D, from: string, to: string, angle: number, box: LocalRect, shift: number): Fill {
  const line = gradientLine(box, angle);
  const gradient = ctx.createLinearGradient(line.x0 - shift, line.y0, line.x1 - shift, line.y1);
  try {
    gradient.addColorStop(0, from);
    gradient.addColorStop(1, to);
  } catch {
    return from;
  }
  return gradient;
}

// Canvas pixels to a project pixel where the context stands now: a canvas measures a shadow and a filter in its own
// pixels, whatever the drawing's scale.
function canvasScale(ctx: Ctx2D): number {
  const m = ctx.getTransform();
  return Math.hypot(m.a, m.b);
}

// The band of a shine as a fill: clear, up to the light's colour at its strength in the middle, and clear again,
// across the band where it stands on the letters' box now. shift: as for a text's gradient.
function shineFill(ctx: Ctx2D, shine: ShineLook, box: LocalRect, shift: number): Fill {
  const line = shineLine(box, shine.p, shine.angle, shine.width);
  const band = ctx.createLinearGradient(line.x0 - shift, line.y0, line.x1 - shift, line.y1);
  band.addColorStop(0, withAlpha(shine.color, 0));
  band.addColorStop(0.5, withAlpha(shine.color, shine.strength));
  band.addColorStop(1, withAlpha(shine.color, 0));
  return band;
}

// The shade laid over pale letters during a shine: black at `shade` away from the band, clear in its middle, along a
// line through the band's middle twice as long as the band is thick, so it fades out across the band's soft edges.
function shadeFill(ctx: Ctx2D, shine: ShineLook, box: LocalRect, shift: number, shade: number): Fill {
  const line = shineLine(box, shine.p, shine.angle, shine.width);
  const dx = (line.x1 - line.x0) / 2;
  const dy = (line.y1 - line.y0) / 2;
  const dark = ctx.createLinearGradient(line.x0 - dx - shift, line.y0 - dy, line.x1 + dx - shift, line.y1 + dy);
  dark.addColorStop(0, `rgba(0,0,0,${shade})`);
  dark.addColorStop(0.5, "rgba(0,0,0,0)");
  dark.addColorStop(1, `rgba(0,0,0,${shade})`);
  return dark;
}

// A rounded box path made with arcTo, so every canvas can take it.
function roundedBox(ctx: Ctx2D, box: LocalRect, r: number): void {
  const { left: l, top: t } = box;
  const w = box.right - l;
  const h = box.bottom - t;
  ctx.beginPath();
  ctx.moveTo(l + r, t);
  ctx.arcTo(l + w, t, l + w, t + h, r);
  ctx.arcTo(l + w, t + h, l, t + h, r);
  ctx.arcTo(l, t + h, l, t, r);
  ctx.arcTo(l, t, l + w, t, r);
  ctx.closePath();
}

function drawText(ctx: Ctx2D, doc: TimelineDoc, clip: TextClip, resolveFont: (family: string) => string, look: TextLook = PLAIN_TEXT): void {
  const { fontSize, fontFamily, color, align } = clip.style;
  const extras = textExtras(clip.style);
  const outlined = hasOutline(extras);
  const shadowed = hasShadow(extras);
  const glowing = hasGlow(extras);
  const boxed = hasBackground(extras);
  ctx.font = textFont(clip.style, resolveFont(fontFamily));
  const spacing = letterSpacingOf(clip.style);
  if (spacing !== null) ctx.letterSpacing = spacing;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  const measure = (s: string) => ctx.measureText(s).width;
  // A text with styled spans: each stretch has its own font (its weight and slant) and is measured in it.
  const family = resolveFont(fontFamily);
  const fontOf = (span: TextSpan | null) =>
    textFont(span ? { ...clip.style, fontWeight: span.fontWeight ?? clip.style.fontWeight, italic: span.italic ?? clip.style.italic } : clip.style, family);
  const styled: StyledMeasure | undefined =
    clip.spans && clip.spans.length > 0
      ? (text, span) => {
          if (!span || (span.fontWeight === undefined && span.italic === undefined)) return ctx.measureText(text).width;
          ctx.font = fontOf(span);
          const width = ctx.measureText(text).width;
          ctx.font = fontOf(null);
          return width;
        }
      : undefined;
  // A text whose letter spacing is keyed has its lines broken once, at the widest its keyframes reach, and drawn at
  // the spacing it has now (placeClip): the canvas is set to the widest for the breaking and back again.
  const widest = clip.style.wrap === false ? null : widestSpacing(clip);
  const fixed =
    widest === null
      ? null
      : fixedLines(clip, widest, doc.width, (as) => {
          ctx.letterSpacing = letterSpacingOf(as.style) ?? "0px";
          return { measure, styled };
        });
  // The box the letters take up, worked out once however many of the looks below need it.
  let rect: LocalRect | null = null;
  const lettersBox = () => (rect ??= fixed ? linesRect(clip, fixed, measure) : textRect(clip, doc.width, measure, styled));

  // An animation that moves the text's pieces on their own is running. A blur is so many project pixels at the
  // clip's own size, whatever a piece's own scale.
  const build = look.build;
  const blurScale = build ? canvasScale(ctx) : 1;
  if (build?.by === "clip") {
    // The whole text as one piece: all of it, its crop and its box too, is moved, turned and scaled about the middle
    // of its letters, as a slide moves it, and blurred, then drawn as it always is. Its opacity is the clip's own
    // (clipLook).
    const whole = unitState(build, 0, 1);
    if (whole) {
      const r = lettersBox();
      placeUnit(ctx, whole, (r.left + r.right) / 2, (r.top + r.bottom) / 2);
      if (whole.blur > 0) ctx.filter = blurFilter(whole.blur, blurScale);
    }
  }

  const crop = clip.transform.crop;
  if (crop && isCropped(crop)) {
    const k = cropRect(lettersBox(), crop);
    // An uncut side moves out by the font size, so glyphs wider than their measured advance are not shaved, and by
    // whatever else the text draws around itself: its outline, its glow, its shadow and its box.
    const out =
      fontSize +
      (outlined ? extras.outlineWidth : 0) +
      (glowing ? extras.glowSize * GLOW_WIDE : 0) +
      (shadowed ? extras.shadowBlur + Math.max(Math.abs(extras.shadowX), Math.abs(extras.shadowY)) : 0) +
      (boxed ? extras.backgroundPadding * fontSize : 0);
    if (crop.left === 0) k.left -= out;
    if (crop.top === 0) k.top -= out;
    if (crop.right === 0) k.right += out;
    if (crop.bottom === 0) k.bottom += out;
    ctx.beginPath();
    ctx.rect(k.left, k.top, k.right - k.left, k.bottom - k.top);
    ctx.clip();
  }
  const lines = fixed ?? layoutText(clip, doc.width, measure, styled);
  // With room between its letters, a line is measured wider than its letters by the room after the last one, and a
  // canvas centres or right-aligns that whole width: the letters are moved back to where the alignment means them.
  const shift = spacing === null ? 0 : alignShift(clip.style);
  // What fills the letters and their underline: the text's colour, or one gradient across all of them, in the
  // clip's own pixels, so it is scaled, stretched and turned with the clip.
  const fill = hasGradient(extras) ? gradientFill(ctx, color, extras.gradientColor, extras.gradientAngle, gradientBox(clip, lines, lettersBox(), inkReach(ctx)), shift) : color;

  if (boxed) {
    // One box behind all the lines, as much larger than them as its padding, at its own opacity on top of the clip's.
    const r = lettersBox();
    const pad = extras.backgroundPadding * fontSize;
    const box = { left: r.left - pad, top: r.top - pad, right: r.right + pad, bottom: r.bottom + pad };
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * extras.backgroundOpacity;
    ctx.fillStyle = extras.backgroundColor;
    roundedBox(ctx, box, Math.min(extras.backgroundRadius * fontSize, (box.right - box.left) / 2, (box.bottom - box.top) / 2));
    ctx.fill();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
  } else if (fill !== color) ctx.fillStyle = fill;

  if (shift !== 0) ctx.translate(shift, 0);
  const pieces = look.reveal !== null || look.litWord !== null;
  // Lines, words or letters on their own: the text is cut into them once, and every pass below draws them where the
  // animation has brought each. When all of them are at rest there is no plan, and the text is drawn in whole lines.
  let plan: UnitPlan | null = null;
  if (build && build.by !== "clip" && look.reveal === null) {
    const placed = styled ? null : placeGraphemes(clip.text, lines);
    const cut = unitPieces(clip, lines, lines.map((line, n) => line.cells ?? placed?.[n] ?? []), build.by, look.litWord, styled ?? ((text) => measure(text)));
    const states = Array.from({ length: cut.count }, (_, i) => unitState(build, i, cut.count));
    if (states.some((state) => state !== null)) plan = { pieces: cut.pieces, states, alpha: ctx.globalAlpha };
  }
  // The glow's passes, one for each whole part of its strength and one for what is left over.
  const glowShares = glowing ? glowPasses(extras.glowStrength) : [];
  // over: one fill, already set, in place of every colour the letters have: a shine's band, which is laid on once.
  // cast: the sideways offset, in canvas pixels, of the glow's or the shadow's light the pass casts; null for none.
  // last: no pass after this one fills the letters again.
  const letters = (outline: boolean, over: Fill | null = null, cast: number | null = null, last = true) => {
    if (plan) {
      const pass = { outline, cast, last };
      // The letters' box is measured before any piece changes the canvas's font, and only for a pass a piece may only
      // cast its light in.
      const box = cast !== null && !last ? lettersBox() : null;
      const paint = { fill, lit: look.litColor, over, fontOf: styled ? fontOf : null, k: blurScale, box, reach: fontSize + (outlined ? extras.outlineWidth : 0) };
      drawTextUnits(ctx, clip, plan, paint, pass);
      return;
    }
    if (styled) {
      drawStyledLines(ctx, clip, lines, look, fontOf, fill, outline, over);
      return;
    }
    if (pieces) {
      drawTextPieces(ctx, clip, lines, over ? { ...look, litWord: null } : look, measure, over ?? fill, outline);
      // The pieces are drawn from the left and in their own colours; the next pass starts as this one did.
      ctx.textAlign = align;
      ctx.fillStyle = over ?? fill;
      return;
    }
    for (const line of lines) {
      if (outline) {
        ctx.strokeText(line.text, line.x, line.y);
        continue;
      }
      if (extras.underline) {
        const width = measure(line.text);
        underline(ctx, clip, align === "left" ? line.x : align === "right" ? line.x - width : line.x - width / 2, line.y, lettersWidth(clip.style, line.text, width));
      }
      ctx.fillText(line.text, line.x, line.y);
    }
  };
  // The band of light of a shine, laid over the letters once everything else of the text is down.
  const shining = () => {
    const shine = look.shine;
    if (!shine) return;
    // The letters are filled again in place of their colours, so it falls on the letters, on the ones a typewriter
    // has typed so far and where an animation has brought each. Pale letters are first dimmed a little away from the
    // band, on the letters alone (source-atop: on the text's own layer that is the text itself).
    ctx.save();
    const shade = shineShade(clip.style, shine);
    if (shade > 0) {
      ctx.globalCompositeOperation = "source-atop";
      const dark = shadeFill(ctx, shine, lettersBox(), shift, shade);
      ctx.fillStyle = dark;
      letters(false, dark);
    }
    // Then the band is added to them as light, once, so at its middle the letters take its strength of it.
    ctx.globalCompositeOperation = "lighter";
    const band = shineFill(ctx, shine, lettersBox(), shift);
    ctx.fillStyle = band;
    letters(false, band);
    // And it blooms past their edges where it crosses them: the lit letters' own soft light, straight under them,
    // which comes only from where the band is, so it is as wide as the band. A tight glint, then a wider glow, each
    // laid behind what the text has drawn, so it shows past the letters (the text's own layer is clear there) and
    // adds nothing more to them.
    ctx.globalCompositeOperation = "destination-over";
    const k = canvasScale(ctx);
    ctx.shadowColor = shine.color;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    for (const reach of SHINE_BLOOM) {
      ctx.shadowBlur = fontSize * reach * k;
      letters(false, band);
    }
    ctx.restore();
  };
  if (!outlined && !shadowed && !glowing) {
    // Plain text, the common case: one pass.
    if (pieces && !styled && !plan) drawTextPieces(ctx, clip, lines, look, measure, fill);
    else letters(false);
    shining();
    return;
  }
  if (outlined) {
    // Twice the width, since half of a canvas outline falls inside the letters, where the letters cover it.
    ctx.lineJoin = "round";
    ctx.lineWidth = extras.outlineWidth * 2;
    ctx.strokeStyle = extras.outlineColor;
  }
  // A canvas shadow ignores the drawing scale, so a glow's size and a shadow's blur and offsets are scaled by hand to
  // stay the same share of the picture in the preview, a thumbnail and an export.
  const m = glowing || shadowed ? ctx.getTransform() : null;
  const k = m ? Math.hypot(m.a, m.b) : 1;
  if (glowing) {
    // A glow is the letters' own shadow, soft and straight under them, in the glow's colour: the one way every
    // canvas, a worker's too, can spread light around a shape. It goes down first, under the drop shadow: a wide
    // soft pass and a tight hot core (glowLayers), each once for each pass its strength asks for; a pass that is a
    // share of one is that much fainter.
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    const passes = glowLayers(extras.glowColor, extras.glowSize, glowShares);
    passes.forEach((pass, n) => {
      ctx.shadowBlur = pass.blur * k;
      ctx.shadowColor = pass.color;
      // Without an outline or a shadow, the last glow's letters are the letters.
      const last = !outlined && !shadowed && n === passes.length - 1;
      if (outlined) letters(true, null, 0, last);
      letters(false, null, 0, last);
    });
    ctx.shadowColor = "transparent";
  }
  if (shadowed) {
    ctx.shadowColor = withAlpha(extras.shadowColor, extras.shadowOpacity);
    ctx.shadowBlur = extras.shadowBlur * k;
    ctx.shadowOffsetX = extras.shadowX * k;
    ctx.shadowOffsetY = extras.shadowY * k;
    if (outlined) letters(true, null, extras.shadowX * k, false);
    letters(false, null, extras.shadowX * k, !outlined);
    ctx.shadowColor = "transparent";
  }
  // With an outline the letters are drawn again with no glow and no shadow, so no letter's glow or shadow is left
  // lying on an outline. Without one, the letters last drawn are the letters.
  if (outlined) {
    letters(true);
    letters(false);
  }
  shining();
}

// Whether a text is painted on a layer of its own before it joins the frame. Each thing a text draws (a glow's
// passes, an outline, a shadow, the letters) is blended onto the frame on its own, so at an opacity below 1 or with a
// blend the outline shows through the letters and every pass counts twice. On a layer the text is painted whole and
// opaque, and its opacity and blend are applied once, to the finished picture. A glow always takes the layer; an
// outline or a shadow only when the text is faded or blended; plain letters never, as they are one draw as it is.
// A shine takes the layer, so its light falls on the text's own picture and nothing under it; it keeps it between its
// crossings too, so a faded or blended text does not change as a crossing starts or ends.
function textOnLayer(clip: TextClip, alpha: number, composite: GlobalCompositeOperation | null): boolean {
  const extras = textExtras(clip.style);
  if (hasGlow(extras) || (clip.shine && (clip.shine.strength ?? SHINE_DEFAULTS.strength) > 0)) return true;
  return (hasOutline(extras) || hasShadow(extras)) && (alpha < 1 || composite !== null);
}

// A canvas kept to be drawn on again, and the size it was made at.
type Kept = { width: number; height: number; ctx: Ctx2D };

// Canvases the size of the frame being drawn, one for each use, for a picture that has to be finished on its own
// before it joins the frame, kept in `kept` between the times they are asked for: a new one only for a new size.
// OffscreenCanvases, which a page and a worker both have; null where there are none.
function layersIn(kept: Map<LayerUse, Kept>): (width: number, height: number, use: LayerUse) => Ctx2D | null {
  return (width, height, use) => {
    const had = kept.get(use);
    if (had && had.width === width && had.height === height) return had.ctx;
    const ctx = typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(width, height).getContext("2d");
    if (ctx) kept.set(use, { width, height, ctx });
    else kept.delete(use);
    return ctx;
  };
}

// The ones every frame shares unless a caller brings its own (the preview's), kept between frames.
const sharedLayers = new Map<LayerUse, Kept>();
const defaultLayer = layersIn(sharedLayers);

// The layer kept for one use, the size of the frame's canvas. Null where none can be made: what wanted it is then
// drawn straight onto the frame.
function layerFor(ctx: Ctx2D, options: DrawOptions, use: LayerUse): Ctx2D | null {
  return (options.makeLayer ?? defaultLayer)(ctx.canvas.width, ctx.canvas.height, use);
}

// Something painted on a layer by itself. The layer is emptied and stands as the frame stands now (the frame's own
// transform), so what paint draws lands where it would have on the frame. Whatever paint sets on the layer is taken
// off again when it is done.
function paintOn(ctx: Ctx2D, layer: Ctx2D, paint: (layer: Ctx2D) => void): void {
  layer.save();
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  layer.setTransform(ctx.getTransform());
  try {
    paint(layer);
  } finally {
    layer.restore();
  }
}

// A clip painted plain on the layer for one use, for an effect that works on the whole of it at once before it joins
// the frame as one picture (joinLayer). Hands back the layer, or null where none can be made, with nothing painted:
// the caller then draws the clip as it is.
export function paintOnLayer(ctx: Ctx2D, options: DrawOptions, use: LayerUse, paint: (layer: Ctx2D) => void): Ctx2D | null {
  const layer = layerFor(ctx, options, use);
  if (layer) paintOn(ctx, layer, paint);
  return layer;
}

// How a layer joins the frame. alpha: the opacity of that draw. composite: its blend. filter: a canvas filter on it,
// its lengths already in canvas pixels. Each holds for that one draw; one left out is the frame's own, as it stands.
export type LayerJoin = { alpha?: number; composite?: GlobalCompositeOperation | null; filter?: string | null };

// A layer drawn onto the frame, once and pixel for pixel: it is the size of the frame's canvas, so nothing is scaled
// and nothing softens. The frame is left as it was, its transform too.
export function joinLayer(ctx: Ctx2D, layer: Ctx2D, join: LayerJoin = {}): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (join.alpha !== undefined) ctx.globalAlpha = join.alpha;
  if (join.composite) ctx.globalCompositeOperation = join.composite;
  if (join.filter) ctx.filter = join.filter;
  ctx.drawImage(layer.canvas, 0, 0);
  ctx.restore();
}

// A picture with its colour changes. What a canvas filter can do (brightness, contrast, saturation, hue, blur) is set
// as one. Warming, cooling and a vignette need the picture on a layer of its own first, so they touch nothing under it
// and nothing outside it; the finished layer is then drawn onto the frame with the clip's own opacity and blend.
// paint: draws the picture into a context. box: where it lands, in the clip's own pixels. cutout: the picture may
// have see-through parts (an image), which the warming must leave see-through.
function drawAdjusted(ctx: Ctx2D, adjust: FullAdjust, box: LocalRect, cutout: boolean, paint: (target: Ctx2D) => void, options: DrawOptions): void {
  const m = ctx.getTransform();
  const filter = adjustFilter(adjust, Math.hypot(m.a, m.b));
  const layer = needsLayer(adjust) ? (options.makeLayer ?? defaultLayer)(ctx.canvas.width, ctx.canvas.height, "tone") : null;
  if (!layer) {
    if (filter) ctx.filter = filter;
    paint(ctx);
    return;
  }
  const { width, height } = ctx.canvas;
  layer.save();
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, width, height);
  layer.setTransform(m);
  if (filter) layer.filter = filter;
  paint(layer);
  if (filter) layer.filter = "none";
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  if (adjust.temperature !== 0) {
    layer.globalCompositeOperation = "multiply";
    layer.fillStyle = temperatureColor(adjust.temperature);
    layer.fillRect(box.left, box.top, w, h);
    if (cutout) {
      // The multiply filled the see-through parts too: the picture's own shape cuts them out again.
      layer.globalCompositeOperation = "destination-in";
      paint(layer);
    }
  }
  if (adjust.vignette > 0) {
    const cx = (box.left + box.right) / 2;
    const cy = (box.top + box.bottom) / 2;
    const reach = Math.hypot(w, h) / 2;
    const shade = layer.createRadialGradient(cx, cy, reach * 0.45, cx, cy, reach);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(1, `rgba(0,0,0,${adjust.vignette})`);
    layer.globalCompositeOperation = "source-atop";
    layer.fillStyle = shade;
    layer.fillRect(box.left, box.top, w, h);
  }
  layer.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer.canvas, 0, 0);
  ctx.setTransform(m);
}

// The finisher every frame shares unless a caller brings its own: made the first time a picture needs one.
let sharedFinisher: Finisher | undefined;

// What the graphics card is to do to a picture: its grade and its stylised effects. Null when it has neither, which
// is every picture until one is set, so a plain picture never goes near the card. A number that only shapes an effect
// (how far a glow reaches, a blur's angle) is not an effect, and alone sends nothing there. shown: what the clip
// shows, in its own pixels, whose middle a zoom blur closes in on; without it that is the frame's own middle.
function finishOf(ctx: Ctx2D, doc: TimelineDoc, clip: { grade?: Grade }, adjust: FullAdjust, frame: number, shown?: LocalRect): FinishPass | null {
  const grade = bakeGrade(clip.grade, doc.luts);
  if (!grade && STYLE_KEYS.every((key) => adjust[key] === 0)) return null;
  const { sharpen, grain, pixelate, split, glitch, vhs, glow, glowSpread, glowThreshold, dirBlur, dirBlurAngle, zoomBlur } = adjust;
  const pass: FinishPass = {
    style: { sharpen, grain, pixelate, split, glitch, vhs, glow, glowSpread, glowThreshold, dirBlur, dirBlurAngle, zoomBlur },
    grade,
    project: { width: doc.width, height: doc.height },
    scale: ctx.canvas.width / doc.width,
    time: frame / doc.fps,
  };
  if (zoomBlur > 0 && shown) {
    // Where its middle lands on the canvas as the frame stands now, as shares of the canvas.
    const m = ctx.getTransform();
    const x = (shown.left + shown.right) / 2;
    const y = (shown.top + shown.bottom) / 2;
    pass.middle = { x: (m.a * x + m.c * y + m.e) / ctx.canvas.width, y: (m.b * x + m.d * y + m.f) / ctx.canvas.height };
  }
  return pass;
}

// Whether what the card does reaches past the picture's own edge: a glow lights what is round it, and a blur along a
// line or towards the middle smears its edge outwards.
function spills(pass: FinishPass): boolean {
  return pass.style.glow > 0 || pass.style.dirBlur > 0 || pass.style.zoomBlur > 0;
}

// A picture that is graded or stylised: painted on a layer of its own, the size of the frame, handed to the
// graphics card, and the finished frame-sized picture drawn onto the frame with the clip's own opacity and blend.
// The effects work on the picture as it sits in the frame, so a grain speck or a pixelated block is the same size
// however the clip is scaled. False when there is no layer to paint on: the caller then draws the picture plain.
// Where there is a layer but no graphics card, the picture is drawn from the layer as it is.
function drawFinished(ctx: Ctx2D, pass: FinishPass, paint: (target: Ctx2D) => void, options: DrawOptions): boolean {
  const { width, height } = ctx.canvas;
  const layer = (options.makeLayer ?? defaultLayer)(width, height, "finish");
  if (!layer) return false;
  const finisher = options.finish === undefined ? (sharedFinisher ??= createFinisher()) : options.finish;
  const m = ctx.getTransform();
  layer.save();
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, width, height);
  layer.setTransform(m);
  paint(layer);
  layer.restore();
  const finished = finisher?.(layer.canvas, width, height, pass) ?? layer.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(finished, 0, 0);
  ctx.setTransform(m);
  return true;
}

// A picture cut to its mask: painted whole on a layer of its own, the mask's shape then keeps (or, inverted, takes
// out) its part of that layer, and the layer joins the frame. box: what the mask's shares are shares of, in the
// clip's own pixels. The mask's soft edge is a canvas blur on the shape. False when there is no layer to paint on:
// the caller then draws the picture unmasked.
function drawMasked(ctx: Ctx2D, mask: Mask, box: LocalRect, paint: (target: Ctx2D) => void, options: DrawOptions): boolean {
  const { width, height } = ctx.canvas;
  const layer = (options.makeLayer ?? defaultLayer)(width, height, "mask");
  if (!layer) return false;
  const m = ctx.getTransform();
  layer.save();
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, width, height);
  layer.setTransform(m);
  paint(layer);
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  const mw = mask.width * w;
  const mh = mask.height * h;
  const cx = box.left + mask.x * w;
  const cy = box.top + mask.y * h;
  const blur = mask.feather * (Math.min(mw, mh) / 2) * Math.hypot(m.a, m.b);
  layer.globalCompositeOperation = mask.invert ? "destination-out" : "destination-in";
  if (blur > 0.01) layer.filter = `blur(${Number(blur.toFixed(2))}px)`;
  layer.fillStyle = "#000000";
  layer.beginPath();
  if (mask.shape === "ellipse") layer.ellipse(cx, cy, mw / 2, mh / 2, 0, 0, Math.PI * 2);
  else layer.rect(cx - mw / 2, cy - mh / 2, mw, mh);
  layer.fill();
  layer.restore();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(layer.canvas, 0, 0);
  ctx.setTransform(m);
  return true;
}

// An adjustment layer: the frame as drawn so far is copied to a layer, and drawn back over itself with the layer's
// colour changes, grade and stylised effects, as much of it as the layer's opacity. A layer that changes nothing, or
// is fully see-through, draws nothing. Without a canvas to copy the frame to, it is left out.
function drawAdjustment(ctx: Ctx2D, doc: TimelineDoc, clip: AdjustmentClip, frame: number, options: DrawOptions): void {
  const amount = effectiveTransform(clip, frame).opacity;
  if (amount <= 0) return;
  const adjust = adjustAt(clip, frame);
  const toned = TONE_KEYS.some((key) => adjust[key] !== 0);
  const pass = finishOf(ctx, doc, clip, adjust, frame);
  if (!toned && !pass) return;
  const { width, height } = ctx.canvas;
  const under = (options.makeLayer ?? defaultLayer)(width, height, "under");
  if (!under) return;
  under.save();
  under.setTransform(1, 0, 0, 1, 0, 0);
  under.clearRect(0, 0, width, height);
  under.drawImage(ctx.canvas, 0, 0);
  under.restore();
  // The copy goes back pixel for pixel: it is already the size of the canvas, so nothing is scaled and nothing softens.
  const paint = (target: Ctx2D) => {
    target.save();
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.drawImage(under.canvas, 0, 0);
    target.restore();
  };
  const whole = { left: 0, top: 0, right: doc.width, bottom: doc.height };
  const tone = (target: Ctx2D) => (toned ? drawAdjusted(target, adjust, whole, false, paint, options) : paint(target));
  const finished = (target: Ctx2D) => {
    if (!pass || !drawFinished(target, pass, tone, options)) tone(target);
  };
  ctx.save();
  ctx.globalAlpha = amount;
  // With a mask, only that part of the frame takes the change: the mask as it is at this frame, when it moves.
  const mask = maskAt(clip, frame);
  if (!mask || !drawMasked(ctx, mask, whole, finished, options)) finished(ctx);
  ctx.restore();
}

// A second kept canvas, the size of the picture being keyed, apart from the frame's layer: a keyed picture is what
// that layer is then painted from. One at a time, in `kept`.
function keyLayerIn(kept: { layer: Kept | null }): (width: number, height: number) => Ctx2D | null {
  return (width, height) => {
    if (kept.layer && kept.layer.width === width && kept.layer.height === height) return kept.layer.ctx;
    // Read back every frame, so it is kept where reading is cheap.
    const ctx = typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    kept.layer = ctx ? { width, height, ctx } : null;
    return ctx;
  };
}

const sharedKeyLayer: { layer: Kept | null } = { layer: null };
const defaultKeyLayer = keyLayerIn(sharedKeyLayer);

// The picture with its key colour taken out: drawn at its own size on a canvas of its own, its pixels read, keyed and
// put back. Everything after (the crop, the flip, the colours) then draws from that canvas. The picture itself where
// there is no canvas to key on.
function keyed(source: ResolvedSource, key: ChromaKey, options: DrawOptions): ResolvedSource {
  const width = Math.max(1, Math.round(source.width));
  const height = Math.max(1, Math.round(source.height));
  const layer = (options.makeKeyLayer ?? defaultKeyLayer)(width, height);
  if (!layer) return source;
  layer.clearRect(0, 0, width, height);
  layer.drawImage(source.image, 0, 0, width, height);
  const pixels = layer.getImageData(0, 0, width, height);
  keyOut(pixels.data, key);
  layer.putImageData(pixels, 0, 0);
  return { image: layer.canvas, width, height };
}

// More kept canvases, each the size of a picture being mixed from two frames: what it is then keyed or painted from.
// One for each size lately mixed, a few at most, so two smoothed clips of different sizes on the frame at once (one
// crossfading into the other, say) do not each make a new canvas every frame. Kept in `kept`, the oldest first.
const BLEND_LAYERS_KEPT = 3;

function blendLayersIn(kept: Kept[]): (width: number, height: number) => Ctx2D | null {
  return (width, height) => {
    const had = kept.find((layer) => layer.width === width && layer.height === height);
    if (had) return had.ctx;
    const ctx = typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(width, height).getContext("2d");
    if (!ctx) return null;
    kept.push({ width, height, ctx });
    if (kept.length > BLEND_LAYERS_KEPT) kept.shift(); // the one made longest ago
    return ctx;
  };
}

const sharedBlendLayers: Kept[] = [];
const defaultBlendLayer = blendLayersIn(sharedBlendLayers);

// Canvases for one picture drawn apart from the preview (a saved frame, the dashboard picture, a tile of the contact
// sheet): its layers and the canvases its keyed and mixed pictures are made on, made as the shared ones are but its
// own, and let go of with it. So a picture at the export's size never grows the preview's kept canvases to its size
// and leaves them so, nor has the preview make its own again after each such picture.
export function ownCanvases(): Required<Pick<DrawOptions, "makeLayer" | "makeKeyLayer" | "makeBlendLayer">> {
  return { makeLayer: layersIn(new Map()), makeKeyLayer: keyLayerIn({ layer: null }), makeBlendLayer: blendLayersIn([]) };
}

// Lets go of every canvas the frames share and keep between them, and of the shared finisher, whose graphics card
// context then goes when the page next collects garbage: for the editor closing, so none of it outlives the preview.
// What is drawn after makes its own again the first time it needs one.
export function releaseKeptCanvases(): void {
  sharedLayers.clear();
  sharedKeyLayer.layer = null;
  sharedBlendLayers.length = 0;
  sharedFinisher = undefined;
}

// Smooth slow motion: a picture handed over with the frame that follows it becomes the two mixed, the first drawn
// whole and the second over it at the mix, on a canvas of the picture's own size. Everything after (the key, the crop,
// the colours, the clip's opacity and blend) then works on that one picture, as on any other. A moment on the first
// frame draws it alone, one on or past the second draws that alone, and neither needs the canvas; with no canvas to
// mix on, the first frame is drawn. This blends frames: it makes no new ones, so fast movement shows as a double image.
function blended(source: ResolvedSource, options: DrawOptions): ResolvedSource {
  const next = source.next;
  if (!next || !(next.mix > 0)) return source;
  if (next.mix >= 1) return { image: next.image, width: source.width, height: source.height };
  const width = Math.max(1, Math.round(source.width));
  const height = Math.max(1, Math.round(source.height));
  const layer = (options.makeBlendLayer ?? defaultBlendLayer)(width, height);
  if (!layer) return source;
  layer.globalAlpha = 1;
  layer.clearRect(0, 0, width, height);
  layer.drawImage(source.image, 0, 0, width, height);
  layer.globalAlpha = next.mix;
  layer.drawImage(next.image, 0, 0, width, height);
  layer.globalAlpha = 1;
  return { image: layer.canvas, width, height };
}

function drawMedia(ctx: Ctx2D, doc: TimelineDoc, clip: MediaClip & { type: "video" | "image" }, frame: number, options: DrawOptions): void {
  const given = options.resolveSource?.(clip, frame) ?? null;
  // Two frames are mixed only on a frame where the clip plays slower than recorded: a ramp's fast stretches draw the
  // frame shown at the moment alone. A picture handed over alone is never asked about.
  const raw = hasPicture(given) && given.next && slowAt(clip, frame) ? blended(given, options) : given;
  const source = hasPicture(raw) && clip.chroma ? keyed(raw, clip.chroma, options) : raw;
  const size = mediaSize(doc, clip, source);
  const crop = clip.transform.crop;
  const k = cropRect(centred(size), crop);
  if (hasPicture(source)) {
    const adjust = adjustAt(clip, frame);
    const pass = finishOf(ctx, doc, clip, adjust, frame, k);
    const rounding = clip.rounding ?? 0;
    // The clip's own shape and stance, set on whatever it is about to be drawn on.
    const shape = (on: Ctx2D) => {
      if (rounding > 0) {
        // Rounded corners: everything this clip draws from here on stays inside the rounded box of what is shown.
        roundedBox(on, k, (rounding * Math.min(k.right - k.left, k.bottom - k.top)) / 2);
        on.clip();
      }
      if (clip.type === "video" && clip.steady) {
        // Steadied: the picture is moved back by this frame's share of the camera's shake, and drawn a little larger
        // so that never shows an edge. What is shown stays where it is: the move happens inside the picture's own box.
        const move = moveAt(clip.steady, sourceFrameAt(clip, frame));
        on.beginPath();
        on.rect(k.left, k.top, k.right - k.left, k.bottom - k.top);
        on.clip();
        on.translate(move.dx * size.width, move.dy * size.height);
        on.scale(clip.steady.zoom, clip.steady.zoom);
      }
      const { flipH, flipV } = clip.transform;
      if (flipH || flipV) {
        // Mirrored about the middle of what is shown, so a cropped picture stays where it is.
        const cx = (k.left + k.right) / 2;
        const cy = (k.top + k.bottom) / 2;
        on.translate(cx, cy);
        on.scale(flipH ? -1 : 1, flipV ? -1 : 1);
        on.translate(-cx, -cy);
      }
    };
    const paint = (target: Ctx2D) => {
      if (!crop || !isCropped(crop)) {
        target.drawImage(source.image, -size.width / 2, -size.height / 2, size.width, size.height);
        return;
      }
      const { width: sw, height: sh } = source;
      target.drawImage(
        source.image,
        crop.left * sw,
        crop.top * sh,
        sw - crop.left * sw - crop.right * sw,
        sh - crop.top * sh - crop.bottom * sh,
        k.left,
        k.top,
        k.right - k.left,
        k.bottom - k.top,
      );
    };
    const toned = TONE_KEYS.some((key) => adjust[key] !== 0);
    // A keyed picture has see-through parts, as an image may.
    const tone = (target: Ctx2D) => (toned ? drawAdjusted(target, adjust, k, clip.type === "image" || !!clip.chroma, paint, options) : paint(target));
    if (pass && spills(pass)) {
      // A glow or a smear reaches past the picture's own edge. So the picture is given its whole shape first (its
      // rounded corners, its steadied box, its mask) on the layer the card works from, and nothing cuts the frame:
      // what the card hands back lands on all of it. Without a layer the clip is drawn in its shape, plain.
      // The picture is toned inside a save of its own, so a blur of its colours stays on the picture and is not left
      // on the mask's layer to soften the mask's own edge.
      const kept = (target: Ctx2D) => {
        target.save();
        tone(target);
        target.restore();
      };
      // The mask as it is at this frame, when it moves.
      const mask = maskAt(clip, frame);
      const shaped = (target: Ctx2D) => {
        target.save();
        shape(target);
        if (!mask || !drawMasked(target, mask, k, kept, options)) tone(target);
        target.restore();
      };
      if (!drawFinished(ctx, pass, shaped, options)) shaped(ctx);
      return;
    }
    shape(ctx);
    const finished = (target: Ctx2D) => {
      if (!pass || !drawFinished(target, pass, tone, options)) tone(target);
    };
    // The mask as it is at this frame, when it moves.
    const mask = maskAt(clip, frame);
    if (!mask || !drawMasked(ctx, mask, k, finished, options)) finished(ctx);
    return;
  }
  ctx.fillStyle = PLACEHOLDER_FILL[clip.type];
  ctx.fillRect(k.left, k.top, k.right - k.left, k.bottom - k.top);
  ctx.fillStyle = "#ededed";
  ctx.font = `500 ${Math.round(doc.width * 0.04)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(options.placeholderLabel?.(clip) ?? (clip.type === "video" ? "Video" : "Image"), (k.left + k.right) / 2, (k.top + k.bottom) / 2);
}

// A whip's smear is spread in steps that each double its copies, until they sit at most SMEAR_GAP canvas pixels apart,
// in at most SMEAR_STEPS_MAX steps: 128 copies. A longer smear has its copies further apart, but each is then a 128th of
// the picture, too faint to make out.
const SMEAR_GAP = 2;
const SMEAR_STEPS_MAX = 7;

// Set while a smeared clip is painted: a whip inside a nest that is itself whipping is smeared with the nest, since the
// two would need the same layers. A clip with motion blur holds the same two layers, and is kept by the same rule.
let smearing = false;

// Painting with that set, and unset again whatever happens.
function whileSmearing(paint: () => void): void {
  smearing = true;
  try {
    paint();
  } finally {
    smearing = false;
  }
}

// A whip's motion blur, as a camera's shutter makes one: the clip is drawn once on a layer of its own, then spread
// evenly along its move, as if drawn at every place it passes while the frame is exposed. Each step adds the layer to
// itself moved half a step either way, each copy at half strength, so k steps make 2^k evenly weighted copies from 4k
// quick draws, close enough together to read as one smear. Adding the copies, not stacking them, keeps what is
// see-through right: the smear fades out at its ends as a real one does, and the whole is exactly as solid as the
// clip. The caller then joins it to the frame with the clip's own opacity and blend. The preview, a saved frame and
// the export all draw it here, so they match. Hands back the layer the smear ends on, or null when there is no layer
// or the smear is under a canvas pixel: the caller then draws the clip as it is.
function drawSmeared(ctx: Ctx2D, smear: Smear, paint: (target: Ctx2D) => void, options: DrawOptions): Ctx2D | null {
  if (smearing) return null;
  const m = ctx.getTransform();
  // In canvas pixels. A whip moves straight across or straight up and down, and a frame is only ever scaled onto its canvas.
  const across = Math.abs(m.a * smear.dx + m.c * smear.dy);
  const down = Math.abs(m.b * smear.dx + m.d * smear.dy);
  const horizontal = across >= down;
  const length = horizontal ? across : down;
  if (length < 1) return null;
  const { width, height } = ctx.canvas;
  // Both layers are asked for before anything is painted: without either, the clip is drawn as it is.
  const first = layerFor(ctx, options, "motion");
  const second = first && layerFor(ctx, options, "motion-spread");
  if (!first || !second) return null;
  paintOn(ctx, first, (layer) => whileSmearing(() => paint(layer)));
  const steps = Math.min(SMEAR_STEPS_MAX, Math.max(1, Math.ceil(Math.log2(length / SMEAR_GAP))));
  const gap = length / 2 ** steps;
  let from = first;
  let to = second;
  for (let i = 0; i < steps; i++) {
    spreadStep(from, to, (gap * 2 ** i) / 2, horizontal, width, height);
    [from, to] = [to, from];
  }
  return from;
}

// One step of a smear: the picture on `from` added to itself `half` canvas pixels either way along the move, each copy
// at half strength, onto `to`. Where a moved copy leaves a strip bare at the canvas's edge, that edge's own pixels are
// stretched across it, as if the picture went on past the frame: a clip that crosses the edge smears there as it does
// everywhere else, and does not fade into black.
function spreadStep(from: Ctx2D, to: Ctx2D, half: number, horizontal: boolean, width: number, height: number): void {
  const source = from.canvas;
  to.save();
  to.setTransform(1, 0, 0, 1, 0, 0);
  to.clearRect(0, 0, width, height);
  to.globalCompositeOperation = "lighter";
  to.globalAlpha = 0.5;
  if (horizontal) {
    to.drawImage(source, -half, 0);
    to.drawImage(source, width - 1, 0, 1, height, width - half, 0, half, height);
    to.drawImage(source, half, 0);
    to.drawImage(source, 0, 0, 1, height, 0, 0, half, height);
  } else {
    to.drawImage(source, 0, -half);
    to.drawImage(source, 0, height - 1, width, 1, 0, height - half, width, half);
    to.drawImage(source, 0, half);
    to.drawImage(source, 0, 0, width, 1, 0, 0, width, half);
  }
  to.restore();
}

// A clip's motion blur at a frame: the moments its shutter opens and closes, either side of the frame, and where the
// clip is placed at any moment between them. build: for a text, its custom way in or out of the whole text at a moment
// (a Build by "clip"), absent where there is none then: that moves, turns and sizes the letters inside the clip's own
// place, so it is blurred as a move of the place is.
type Shutter = { from: number; to: number; at: (moment: number) => Transform; build?: (moment: number) => Build | undefined };

// A clip with motion blur is drawn as many times as it takes for its copies to sit at most MOTION_GAP canvas pixels
// apart at the part of it that travels furthest, from 2 to MOTION_SAMPLES_MAX of them. Where each copy has to be
// painted afresh and painting is not cheap (a picture or a nest that fills the frame or passes its edge, a tilted
// clip, a text with a soft light round it), at most MOTION_PAINTS_MAX: each may be a pass through the graphics card,
// or a blur of the canvas's own.
const MOTION_GAP = 2;
const MOTION_SAMPLES_MAX = 16;
const MOTION_PAINTS_MAX = 8;

const samePlace = (a: Transform, b: Transform) => a.x === b.x && a.y === b.y && a.scale === b.scale && a.rotation === b.rotation && stretchOf(a) === stretchOf(b);

// Where a whole text's custom way in or out has its letters (unitState), null at rest; and whether two of those are
// the same place.
const wholeState = (build: Build | undefined): UnitState | null => (build?.by === "clip" ? unitState(build, 0, 1) : null);
const samePiece = (a: UnitState | null, b: UnitState | null) =>
  a === b || (a !== null && b !== null && a.dx === b.dx && a.dy === b.dy && a.scale === b.scale && a.rotation === b.rotation);

// A point of a clip's own box moved by such a state, as placeUnit moves it, about the box's middle (the letters' own
// middle, near enough for measuring how far they go).
function pieceMoved(state: UnitState | null, box: LocalRect, x: number, y: number): [number, number] {
  if (!state) return [x, y];
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const turn = (state.rotation * Math.PI) / 180;
  const px = (x - cx) * state.scale;
  const py = (y - cy) * state.scale;
  return [cx + state.dx + px * Math.cos(turn) - py * Math.sin(turn), cy + state.dy + px * Math.sin(turn) + py * Math.cos(turn)];
}

// The box a clip's travel is measured by, in its own pixels about its middle, whether a picture of the clip can
// stand in for it, and whether it is quick to paint afresh. A video, an image and a nest are one picture, costly to
// paint and no larger than this box (but for a blur's soft edge, a glow's light and a smear, which `reach` allows
// for), so one painted whole can be placed again. Text and shapes stay sharp drawn afresh, so their box only says how
// far their corners go: the lines' own width is not measured, the widest they can be is near enough. They are quick
// to draw, but for a text that casts a soft light round its letters (a glow, a blurred shadow): the canvas blurs that
// light again for each copy, a pass or more each, so it is painted afresh no more often than a picture is.
function motionBox(doc: TimelineDoc, clip: Clip, frame: number, t: Transform, options: DrawOptions): { box: LocalRect; reach: number; picture: boolean; quick: boolean } | null {
  if (clip.type === "text") {
    const lines = clip.text.split("\n").length;
    const size = { width: doc.width * TEXT_BOX_WIDTH, height: lines * clip.style.fontSize * lineHeightOf(clip.style) };
    const extras = textExtras(clip.style);
    const soft = hasGlow(extras) || (hasShadow(extras) && extras.shadowBlur > 0);
    return { box: centred(size), reach: 0, picture: false, quick: !soft };
  }
  if (clip.type === "shape") return { box: shapeBox(clip), reach: 0, picture: false, quick: true };
  if (clip.type === "nest") {
    const box = cropRect(centred(doc), t.crop);
    return { box, reach: spillOf(doc, adjustAt(clip, frame), box, t), picture: true, quick: false };
  }
  if (clip.type !== "video" && clip.type !== "image") return null;
  const source = options.resolveSource?.(clip, frame) ?? null;
  const box = cropRect(centred(mediaSize(doc, clip, source)), t.crop);
  return { box, reach: spillOf(doc, adjustAt(clip, frame), box, t), picture: true, quick: false };
}

// How far past its own box a picture paints, in its own pixels: a blur's soft edge, and what the card lays past the
// picture's edge (a glow's light, the smear of a blur along a line or towards the middle). A glow and a blur along a
// line are project pixels on the frame whatever the clip's size, so they reach further in a small clip's own pixels.
function spillOf(doc: TimelineDoc, adjust: FullAdjust, box: LocalRect, t: Transform): number {
  const onFrame = (adjust.glow > 0 ? glowSpill(adjust.glowSpread, doc) : 0) + (adjust.dirBlur > 0 ? adjust.dirBlur / 2 : 0);
  const zoom = adjust.zoomBlur > 0 ? (Math.max(box.right - box.left, box.bottom - box.top) / 2) * zoomSpill(adjust.zoomBlur) : 0;
  return 3 * adjust.blur + zoom + (onFrame > 0 ? onFrame / (t.scale * Math.min(1, stretchOf(t))) : 0);
}

const cornersOf = (box: LocalRect, reach = 0): [number, number][] => [
  [box.left - reach, box.top - reach],
  [box.right + reach, box.top - reach],
  [box.right + reach, box.bottom + reach],
  [box.left - reach, box.bottom + reach],
];

// A clip's motion blur, as a camera's shutter makes one: the clip is drawn at each of several moments, spread evenly
// over the time the shutter is open, and the drawings are averaged, each counting the same. So it is blurred along
// whatever it does in that time, a move, a turn or a change of size, by as far as it gets, and not at all where it is
// still. Averaging the copies, see-through parts and all, and not stacking them, keeps what is see-through right, as
// adding them does for a whip.
// A picture or a nest that sits wholly inside the frame is painted once, and that one painting is placed at each
// moment: nothing of it is off the canvas to be lost. Anything else is painted afresh at each moment, so a clip that
// fills the frame or passes its edge shows no bare strip where a copy of the canvas would have run out.
// Hands back the layer the copies were added up on, for the caller to join to the frame with the clip's own opacity
// and blend, or null when the clip does not move a canvas pixel in that time or there is no layer: the caller then
// draws the clip as it is. The preview, a saved frame and the export all draw it here, so they match.
function drawMoved(
  ctx: Ctx2D,
  doc: TimelineDoc,
  clip: Clip,
  frame: number,
  draw: { t: Transform; text: TextLook; camera?: Axes },
  shutter: Shutter,
  options: DrawOptions,
  resolveFont: (family: string) => string,
): Ctx2D | null {
  if (smearing) return null;
  const first = shutter.at(shutter.from);
  const last = shutter.at(shutter.to);
  // A whole text's custom way in or out, read at each moment as the place is. A text whose pieces move on their own
  // keeps the frame's build for every copy: those moves are not blurred.
  const built = shutter.build && !(draw.text.build && draw.text.build.by !== "clip") ? shutter.build : undefined;
  const pieces = built ? [wholeState(built(shutter.from)), wholeState(draw.text.build), wholeState(built(shutter.to))] : [null, null, null];
  // Still for as long as the shutter is open: the common case, and it costs no more than this.
  if (samePlace(first, draw.t) && samePlace(draw.t, last) && samePiece(pieces[0], pieces[1]) && samePiece(pieces[1], pieces[2])) return null;
  const measured = motionBox(doc, clip, frame, draw.t, options);
  if (!measured) return null;
  const m = ctx.getTransform();
  const onCanvas: Matrix = { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f };
  const placed = (t: Transform) => multiply(onCanvas, placement(t, doc));
  const [opening, now, closing] = [placed(first), placed(draw.t), placed(last)];
  // A tilted clip is seen tilted at each moment, about where it is then: its corners are measured as seen so.
  const tilt = tiltAt(clip, frame);
  const tilted = tilt.x !== 0 || tilt.y !== 0;
  const eye = tilt.perspective * doc.height;
  // How far the corner that goes furthest travels, in canvas pixels, by way of where the frame has it.
  let travel = 0;
  for (const [x, y] of cornersOf(measured.box)) {
    const [a, b, c] = [opening, now, closing].map((on, i) => tiltedPoint(on, tiltAxes(onCanvas, draw.camera), tilt, eye, ...pieceMoved(pieces[i], measured.box, x, y)));
    travel = Math.max(travel, Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y));
  }
  if (!(travel >= 1)) return null;
  const { width, height } = ctx.canvas;
  // One painting can be placed again only when all of it is on the canvas, and when its placement can be undone.
  // A tilted one cannot: moving the tilted picture is not tilting the moved clip, so each copy is painted afresh, and
  // as each is a pass through the graphics card, no more of them than a picture that passes the frame's edge has.
  const back = measured.picture && !tilted ? invert(now) : null;
  const whole =
    back !== null &&
    cornersOf(measured.box, measured.reach).every(([x, y]) => {
      const p = applyTo(now, x, y);
      return p.x >= -0.5 && p.y >= -0.5 && p.x <= width + 0.5 && p.y <= height + 0.5;
    });
  const most = whole || (measured.quick && !tilted) ? MOTION_SAMPLES_MAX : MOTION_PAINTS_MAX;
  const count = Math.min(most, Math.max(2, Math.ceil(travel / MOTION_GAP)));
  // Both layers are asked for before anything is painted: without either, the clip is drawn as it is.
  const one = layerFor(ctx, options, "motion");
  const sum = one && layerFor(ctx, options, "motion-spread");
  if (!one || !sum) return null;
  // What a nest holds is drawn once, before its layers are in use, so a clip moving inside it keeps its own blur; the
  // nest's picture is then all that is placed at each moment.
  const nest = clip.type === "nest" ? nestPicture(ctx, doc, clip, frame, options, m) : undefined;
  // A copy's text look: the frame's, with the whole text's way in as it stands at the copy's moment.
  const textAt = (moment: number): TextLook => {
    if (!built) return draw.text;
    const look: TextLook = { ...draw.text };
    const build = built(moment);
    if (build) look.build = build;
    else delete look.build;
    return look;
  };
  const at = (t: Transform, text: TextLook) => (layer: Ctx2D) =>
    whileSmearing(() => placeClip(layer, doc, clip, frame, { t, text, alpha: 1, nest, camera: draw.camera }, options, resolveFont));
  // The middle of each of `count` equal shares of the time the shutter is open.
  const moments = Array.from({ length: count }, (_, i) => shutter.from + ((shutter.to - shutter.from) * (i + 0.5)) / count);
  if (whole) paintOn(ctx, one, at(draw.t, draw.text));
  sum.save();
  sum.setTransform(1, 0, 0, 1, 0, 0);
  sum.clearRect(0, 0, width, height);
  sum.fillStyle = "#000000";
  moments.forEach((moment, i) => {
    const t = shutter.at(moment);
    if (!whole) paintOn(ctx, one, at(t, textAt(moment)));
    // The copies are kept as a running average: this one is let in by its share of those so far (a half for the
    // second, a third for the third), after what is there has given that share up. Each ends up the same share of
    // the whole. Adding every copy at its final, faint share would not do: a canvas keeps whole numbers, so sixteen
    // sixteenths of a colour would each be rounded, and the picture would come out in sixteen coarse steps.
    const share = 1 / (i + 1);
    if (i > 0) {
      if (whole) sum.setTransform(1, 0, 0, 1, 0, 0);
      sum.globalCompositeOperation = "destination-out";
      sum.globalAlpha = share;
      sum.fillRect(0, 0, width, height);
    }
    sum.globalCompositeOperation = "lighter";
    sum.globalAlpha = share;
    if (whole) {
      // The painting moved from where the frame has the clip to where it is at this moment, in canvas pixels.
      const move = multiply(placed(t), back!);
      sum.setTransform(move.a, move.b, move.c, move.d, move.e, move.f);
    }
    sum.drawImage(one.canvas, 0, 0);
  });
  sum.restore();
  // A fast move leaves its copies further apart than that: they are smeared along it until they meet. Each copy's
  // corners are where its place and, for a whole text's custom way in or out, its build at that moment have them.
  const corners = (moment: number) => {
    const piece = built ? wholeState(built(moment)) : null;
    return cornersOf(measured.box).map(([x, y]) => tiltedPoint(placed(shutter.at(moment)), tiltAxes(onCanvas, draw.camera), tilt, eye, ...pieceMoved(piece, measured.box, x, y)));
  };
  const step = widestStep(moments.map(corners));
  return step && step.gap > MOTION_GAP ? fillGaps(sum, one, step.move, step.gap, !whole) : sum;
}

// A motion blur's copies sit at most MOTION_GAP canvas pixels apart where MOTION_SAMPLES_MAX of them will do it. A
// faster move leaves them further apart: separate copies with bare stripes between, which do not read as one smear.
// So the added copies are then smeared again along the move from one copy to the next, in steps that each double
// them, until they meet, in at most SPREAD_STEPS_MAX steps (64 for each copy).
const SPREAD_STEPS_MAX = 6;

// The move from one copy to the next where they sit furthest apart, in canvas pixels, and how far apart that is at
// the corner that goes furthest. places: where each copy has the clip's corners, in the order of their moments. Null
// for fewer than two copies. Copies on either side of a hold's jump are read at the frame (transformAt), so the jump
// is never smeared.
function widestStep(places: { x: number; y: number }[][]): { move: Matrix; gap: number } | null {
  let widest = -1;
  let gap = 0;
  for (let i = 0; i + 1 < places.length; i++) {
    const far = Math.max(...places[i].map((p, c) => Math.hypot(places[i + 1][c].x - p.x, places[i + 1][c].y - p.y)));
    if (far > gap) [widest, gap] = [i, far];
  }
  if (widest < 0) return null;
  const [from, to] = [places[widest], places[widest + 1]];
  // Three corners give the whole move, its turn and growth too; a box with no width or height gives only its travel.
  const move = affineThrough([from[0], from[1], from[3]], [to[0], to[1], to[3]]) ?? { a: 1, b: 0, c: 0, d: 1, e: to[0].x - from[0].x, f: to[0].y - from[0].y };
  return { move, gap };
}

// The copies added up on `sum`, each smeared along `move` (one copy to the next, canvas pixels to canvas pixels) over
// the gap about it: k steps, each adding the picture to itself moved a share of that move either way at half
// strength, make each copy 2^k evenly weighted ones spread over one gap, the way a whip's smear is spread. Hands back
// the layer the smear ends on. edges: the clip may reach the canvas's edge, and a moved copy then leaves a strip
// there bare, across which the edge's own pixels are stretched, as a whip's are.
function fillGaps(sum: Ctx2D, spare: Ctx2D, move: Matrix, gap: number, edges: boolean): Ctx2D {
  const steps = Math.min(SPREAD_STEPS_MAX, Math.ceil(Math.log2(gap / MOTION_GAP)));
  let from = sum;
  let to = spare;
  for (let j = 0; j < steps; j++) {
    // A share of the move each way: an eighth of a gap and then a quarter make four copies at −3/8, −1/8, 1/8, 3/8.
    spreadAlong(from, to, move, 2 ** j / 2 ** (steps + 1), edges);
    [from, to] = [to, from];
  }
  return from;
}

// One step of that smear: the picture on `from` added to itself moved `share` of `move` back and on, each copy at
// half strength, onto `to`.
function spreadAlong(from: Ctx2D, to: Ctx2D, move: Matrix, share: number, edges: boolean): void {
  const source = from.canvas;
  const { width, height } = to.canvas;
  to.save();
  to.setTransform(1, 0, 0, 1, 0, 0);
  to.clearRect(0, 0, width, height);
  to.globalCompositeOperation = "lighter";
  to.globalAlpha = 0.5;
  for (const s of [-share, share]) {
    const m = toward(move, s);
    if (edges) drawClamped(to, source, m, width, height);
    else {
      to.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
      to.drawImage(source, 0, 0);
    }
  }
  to.restore();
}

// A canvas-sized picture drawn moved by m (a small move) as if it went on past the canvas: what the move leaves bare
// at a side is filled with that side's own pixels stretched across it, under the same move. A picture moved by part
// of a pixel is not drawn with a soft edge but takes in what lies past its edge, which is nothing, so the pixels just
// inside a moved edge come out faint. So the picture itself is drawn only over the whole pixels it covers fully, and
// each side's stretched pixels fill the rest up to the canvas's edge, the top and bottom across the corners: every
// pixel is drawn once, and a flat picture stays flat to the edge.
function drawClamped(to: Ctx2D, source: CanvasImageSource, m: Matrix, width: number, height: number): void {
  const [tl, tr, bl, br] = [applyTo(m, 0, 0), applyTo(m, width, 0), applyTo(m, 0, height), applyTo(m, width, height)];
  // The whole pixels the moved picture covers at every row and column.
  const x0 = Math.max(0, Math.ceil(Math.max(tl.x, bl.x)));
  const x1 = Math.min(width, Math.floor(Math.min(tr.x, br.x)));
  const y0 = Math.max(0, Math.ceil(Math.max(tl.y, tr.y)));
  const y1 = Math.min(height, Math.floor(Math.min(bl.y, br.y)));
  if (x0 >= x1 || y0 >= y1 || m.a < 0.5 || m.d < 0.5) {
    to.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    to.drawImage(source, 0, 0);
    return;
  }
  const drawn = (clip: [number, number, number, number], from: [number, number, number, number], onto: [number, number, number, number]) => {
    to.save();
    to.setTransform(1, 0, 0, 1, 0, 0);
    to.beginPath();
    to.rect(...clip);
    to.clip();
    to.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
    to.drawImage(source, ...from, ...onto);
    to.restore();
  };
  drawn([x0, y0, x1 - x0, y1 - y0], [0, 0, width, height], [0, 0, width, height]);
  // How far each side's pixels are stretched, in the picture's own pixels: out past the canvas's edge, and in under
  // the picture as far as the whole pixels it covers begin.
  const out = (bare: number, scale: number) => Math.ceil(Math.max(0, bare) / scale) + 1;
  const [left, right] = [out(Math.max(tl.x, bl.x), m.a), out(width - Math.min(tr.x, br.x), m.a)];
  const [top, bottom] = [out(Math.max(tl.y, tr.y), m.d), out(height - Math.min(bl.y, br.y), m.d)];
  const [inLeft, inRight] = [Math.ceil((x0 - Math.min(tl.x, bl.x)) / m.a) + 1, Math.ceil((Math.max(tr.x, br.x) - x1) / m.a) + 1];
  const [inTop, inBottom] = [Math.ceil((y0 - Math.min(tl.y, tr.y)) / m.d) + 1, Math.ceil((Math.max(bl.y, br.y) - y1) / m.d) + 1];
  if (x0 > 0) drawn([0, y0, x0, y1 - y0], [0, 0, 1, height], [-left, 0, left + inLeft, height]);
  if (x1 < width) drawn([x1, y0, width - x1, y1 - y0], [width - 1, 0, 1, height], [width - inRight, 0, inRight + right, height]);
  if (y0 > 0) drawn([0, 0, width, y0], [0, 0, width, 1], [-left, -top, width + left + right, top + inTop]);
  if (y1 < height) drawn([0, y1, width, height - y1], [0, height - 1, width, 1], [-left, height - inBottom, width + left + right, inBottom + bottom]);
}

// A transition's blur in canvas pixels, or 0 when it is too little to see. A filter counts canvas pixels, so the blur,
// which is in project pixels, is scaled by hand to stay the same share of the picture at any size.
function blurOnCanvas(ctx: Ctx2D, blur: number | undefined): number {
  if (!blur) return 0;
  const m = ctx.getTransform();
  const px = Number((blur * Math.hypot(m.a, m.b)).toFixed(2));
  return px > 0.01 ? px : 0;
}

// A blur takes in what lies around each pixel, as far as about three times its own length. Past the canvas's edge
// there is nothing, so a picture that fills the frame would come out fading into see-through all round its border.
const BLUR_REACH = 3;

// A clip painted for a blur. It is drawn a little smaller about the middle of its layer, which leaves room on every
// side, and the picture's outermost pixels are stretched across that room, as if it went on past the frame. `grow` is
// the transform that draws the layer back at its true size, the room falling outside the canvas, where the blur can
// still take it in: the border then blurs as the middle does. What is lost by drawing it smaller is less than the
// blur takes away. paint draws the clip on the layer, which stands as the frame does but smaller; `shrink` is that
// smaller alone, for a picture that is already the size of the canvas. Null where there is no layer.
function paintForBlur(ctx: Ctx2D, options: DrawOptions, px: number, paint: (target: Ctx2D, shrink: Matrix) => void): { layer: Ctx2D; grow: Matrix } | null {
  const { width, height } = ctx.canvas;
  // Whole pixels, so the picture's edge falls on a pixel's edge, and never so much that the picture is under half size.
  const room = Math.max(1, Math.min(Math.ceil(BLUR_REACH * px), Math.floor(Math.min(width, height) / 4)));
  const fx = (width - 2 * room) / width;
  const fy = (height - 2 * room) / height;
  const layer = paintOnLayer(ctx, options, "blur", (target) => {
    const m = target.getTransform();
    target.setTransform(fx * m.a, fy * m.b, fx * m.c, fy * m.d, fx * m.e + room, fy * m.f + room);
    paint(target, { a: fx, b: 0, c: 0, d: fy, e: room, f: room });
  });
  if (!layer) return null;
  const across = width - 2 * room;
  const down = height - 2 * room;
  layer.save();
  layer.setTransform(1, 0, 0, 1, 0, 0);
  // The left and right columns first, then the top and bottom rows across the whole width, which fills the corners.
  layer.drawImage(layer.canvas, room, room, 1, down, 0, room, room, down);
  layer.drawImage(layer.canvas, width - room - 1, room, 1, down, width - room, room, room, down);
  layer.drawImage(layer.canvas, 0, room, width, 1, 0, 0, width, room);
  layer.drawImage(layer.canvas, 0, height - room - 1, width, 1, 0, height - room, width, room);
  layer.restore();
  return { layer, grow: { a: width / across, b: 0, c: 0, d: height / down, e: (-room * width) / across, f: (-room * height) / down } };
}

// A clip cut to what a wipe or an iris has let in of it: drawn whole and plain on a layer of its own, then cut there,
// over the frame, so that the layer joins the frame as one picture with the clip's own opacity and blend. smeared: the
// clip as a whip or its motion blur has already drawn it, the size of the canvas, which is then what is cut. A nest's
// clips are drawn together before the layer is in use, so one of them that is wiping too keeps its own cut. Hands
// back the layer, or null where there is none: the caller then draws the clip whole.
function drawWiped(
  ctx: Ctx2D,
  doc: TimelineDoc,
  clip: Clip,
  frame: number,
  draw: { t: Transform; text: TextLook; camera?: Axes },
  wipe: Wipe,
  smeared: Ctx2D | null,
  options: DrawOptions,
  resolveFont: (family: string) => string,
): Ctx2D | null {
  const layer = layerFor(ctx, options, "wipe");
  if (!layer) return null;
  const m = ctx.getTransform();
  const nest = !smeared && clip.type === "nest" ? nestPicture(ctx, doc, clip, frame, options, m) : undefined;
  paintOn(ctx, layer, (target) => {
    // Whatever drawing the clip sets on the layer (its place, a filter, its rounded corners) is taken off again
    // before the cut, which is over the frame as it stands and must not be filtered or clipped itself.
    target.save();
    if (smeared) {
      target.setTransform(1, 0, 0, 1, 0, 0);
      target.drawImage(smeared.canvas, 0, 0);
    } else {
      placeClip(target, doc, clip, frame, { t: draw.t, text: draw.text, alpha: 1, nest, camera: draw.camera }, options, resolveFont);
    }
    target.restore();
    cutToWipe(target, doc, wipe, Math.hypot(m.a, m.b));
  });
  return layer;
}

// One clip at a transform and alpha, smeared along its move when it is whipping or has motion blur (a whip's own smear
// wins, since it is the longer), cut by a wipe or an iris that is still crossing it, blurred whole when a transition
// blurs it, and painted on a layer of its own first when it is a text that needs one.
function drawClip(
  ctx: Ctx2D,
  doc: TimelineDoc,
  clip: Clip,
  frame: number,
  draw: { t: Transform; alpha: number; text: TextLook; smear?: Smear | null; blur?: number; wipe?: Wipe; shutter?: Shutter | null; camera?: Axes },
  options: DrawOptions,
  resolveFont: (family: string) => string,
): void {
  const composite = clip.type === "placeholder" || clip.type === "adjustment" ? null : compositeOf(clip.blend);
  // On its own layer the clip is drawn whole and plain: the layer takes its opacity and blend as it joins the frame.
  const own = (target: Ctx2D) => placeClip(target, doc, clip, frame, { ...draw, alpha: 1 }, options, resolveFont);
  const blur = blurOnCanvas(ctx, draw.blur);
  const filter = blur > 0 ? `blur(${blur}px)` : null;
  // What moves is smeared first; the smear is what a wipe then cuts, and what is left is what a blur then blurs.
  const smeared = draw.smear ? drawSmeared(ctx, draw.smear, own, options) : draw.shutter ? drawMoved(ctx, doc, clip, frame, draw, draw.shutter, options, resolveFont) : null;
  const moved = (draw.wipe ? drawWiped(ctx, doc, clip, frame, draw, draw.wipe, smeared, options, resolveFont) : null) ?? smeared;
  if (filter) {
    // A nest's clips are drawn where they sit on the frame before the blur's layer is in use, as for a wipe or a
    // motion blur. On that layer the frame stands smaller, and the nest's picture would be made smaller twice: once
    // as its clips are drawn, again as it is placed. Drawn first, a clip blurring inside it keeps its own blur too.
    const nest = !moved && clip.type === "nest" ? nestPicture(ctx, doc, clip, frame, options, ctx.getTransform()) : undefined;
    // A blur works on the clip as one picture, whatever it is made of: a shape, text with an outline, a nest, or the
    // smear or the cut of any of them, which is a picture the size of the canvas already.
    const blurred = paintForBlur(ctx, options, blur, (target, shrink) => {
      if (moved) {
        target.setTransform(shrink.a, shrink.b, shrink.c, shrink.d, shrink.e, shrink.f);
        target.drawImage(moved.canvas, 0, 0);
        return;
      }
      placeClip(target, doc, clip, frame, { t: draw.t, text: draw.text, alpha: 1, nest, camera: draw.camera }, options, resolveFont);
    });
    if (blurred) {
      // Joined as joinLayer joins a layer, but drawn back at its true size.
      const { layer, grow } = blurred;
      ctx.save();
      ctx.setTransform(grow.a, grow.b, grow.c, grow.d, grow.e, grow.f);
      ctx.globalAlpha = draw.alpha;
      if (composite) ctx.globalCompositeOperation = composite;
      ctx.filter = filter;
      ctx.drawImage(layer.canvas, 0, 0);
      ctx.restore();
      return;
    }
  }
  if (moved) {
    // Without a blur, or with no layer to give one room on: the smear or the cut as it is (its border fading, if it
    // is blurred).
    joinLayer(ctx, moved, { alpha: draw.alpha, composite, filter });
    return;
  }
  // Set for a text turned in depth at this frame whose tilt's layer cannot be made: it is drawn flat, as drawTilted
  // leaves any clip without that layer, and so on a layer of its own as a flat text is.
  let flat = false;
  if (clip.type === "text" && textOnLayer(clip, draw.alpha, composite)) {
    // A text turned in depth at this frame is painted whole on the tilt's layer, which joins the frame as one picture
    // with its opacity and blend already, so it needs no layer of its own as well.
    const tiltLayer = turnedAt(clip, frame) ? layerFor(ctx, options, "tilt") : null;
    if (tiltLayer) {
      ctx.save();
      ctx.globalAlpha = draw.alpha;
      if (composite) ctx.globalCompositeOperation = composite;
      drawTilted(ctx, doc, clip, frame, draw, options, resolveFont, tiltLayer);
      ctx.restore();
      return;
    }
    flat = turnedAt(clip, frame);
    // Where no layer can be made, it is drawn straight onto the frame below, as it always was.
    const layer = paintOnLayer(ctx, options, "text", flat ? (target) => flatly(() => own(target)) : own);
    if (layer) {
      joinLayer(ctx, layer, { alpha: draw.alpha, composite });
      return;
    }
  }
  ctx.save();
  ctx.globalAlpha = draw.alpha;
  if (composite) ctx.globalCompositeOperation = composite;
  if (flat) flatly(() => placeClip(ctx, doc, clip, frame, draw, options, resolveFont));
  else placeClip(ctx, doc, clip, frame, draw, options, resolveFont);
  ctx.restore();
}

// A clip placed, turned and scaled to its transform, and drawn. The caller saves and restores around it, and has
// already set the clip's opacity and blend on the context. alpha: that opacity again, for a clip whose parts each
// set their own (a light drawn with no layer). camera: the turn and zoom of the camera that moves the clip, at its
// depth (drawTracks), which t already counts in; a tilt is seen through it.
function placeClip(
  ctx: Ctx2D,
  doc: TimelineDoc,
  clip: Clip,
  frame: number,
  draw: { t: Transform; text: TextLook; alpha: number; nest?: ResolvedSource | null; camera?: Axes },
  options: DrawOptions,
  resolveFont: (family: string) => string,
): void {
  // Turned in depth: painted flat on a layer of its own, and seen tilted from there.
  if (drawTilted(ctx, doc, clip, frame, draw, options, resolveFont)) return;
  const { t } = draw;
  // A nest's clips are drawn where they sit on the frame, before the nest itself is placed; unless that is done
  // already, for a nest placed more than once in a frame.
  const frameTransform = clip.type === "nest" && draw.nest === undefined ? ctx.getTransform() : null;
  // A keyed crop is part of the transform at this frame: the clip is drawn as if it were its own. So is the keyed
  // room between a text's letters.
  const spaced = clip.type === "text" ? textAt(clip, frame) : clip;
  const shown = t.crop === clip.transform.crop ? spaced : ({ ...spaced, transform: { ...spaced.transform, crop: t.crop } } as Clip);
  ctx.translate(t.x * doc.width, t.y * doc.height);
  ctx.rotate((t.rotation * Math.PI) / 180);
  // A stretch widens text glyphs too. Wrapping happens in local units, so it does not change.
  ctx.scale(t.scale * stretchOf(t), t.scale);
  if (shown.type === "text") drawText(ctx, doc, shown, resolveFont, draw.text);
  else if (shown.type === "shape") drawShape(ctx, shown);
  else if (shown.type === "video" || shown.type === "image") drawMedia(ctx, doc, shown as MediaClip & { type: "video" | "image" }, frame, options);
  else if (shown.type === "nest") drawNest(ctx, doc, shown, frame, options, frameTransform ? nestPicture(ctx, doc, shown, frame, options, frameTransform) : (draw.nest ?? null));
  else if (shown.type === "light") drawLit(ctx, doc, shown, frame, draw, options);
}

// Set while a tilted clip is painted flat, so what is painted then is painted flat, and the one layer is never
// wanted twice at once.
let tilting = false;

// Whether drawTilted turns the clip at this frame, a layer given.
function turnedAt(clip: Clip, frame: number): boolean {
  if (tilting) return false;
  const tilt = tiltAt(clip, frame);
  return tilt.x !== 0 || tilt.y !== 0;
}

// Paints with every turn in depth left flat, as drawTilted leaves a clip whose tilt's layer could not be made: for a
// text drawn that way on a layer of its own, so the tilt's layer is not asked for again.
function flatly(paint: () => void): void {
  const was = tilting;
  tilting = true;
  try {
    paint();
  } finally {
    tilting = was;
  }
}

// A clip turned in depth (its tilt, render/tilt.ts): painted flat and whole on a layer of its own, as it would be
// drawn on the frame, then seen tilted by the graphics card, and that picture drawn onto the frame once, with the
// opacity and blend the frame already carries for the clip. It turns about its own place on the canvas (the point it
// also turns and scales about), with the eye in front of that place, its distance a number of frame heights. Being
// part of how the clip is painted, it comes before a smear, a motion blur, a wipe's cut and a blur, which then work
// on the tilted picture. A nest's clips are drawn before the layer is in use, so one tilted inside it keeps its own
// tilt. Where the card cannot do it the clip is drawn flat, from the layer. False when the clip is flat at this frame,
// or there is no layer: the caller then draws it as it is. given: the tilt's layer, when the caller has asked for it.
function drawTilted(
  ctx: Ctx2D,
  doc: TimelineDoc,
  clip: Clip,
  frame: number,
  draw: { t: Transform; text: TextLook; alpha: number; nest?: ResolvedSource | null; camera?: Axes },
  options: DrawOptions,
  resolveFont: (family: string) => string,
  given?: Ctx2D,
): boolean {
  if (tilting) return false;
  const tilt = tiltAt(clip, frame);
  if (tilt.x === 0 && tilt.y === 0) return false;
  const layer = given ?? layerFor(ctx, options, "tilt");
  if (!layer) return false;
  const m = ctx.getTransform();
  const nest = clip.type === "nest" && draw.nest === undefined ? nestPicture(ctx, doc, clip, frame, options, m) : draw.nest;
  paintOn(ctx, layer, (target) => {
    tilting = true;
    try {
      placeClip(target, doc, clip, frame, { ...draw, nest }, options, resolveFont);
    } finally {
      tilting = false;
    }
  });
  const { width, height } = ctx.canvas;
  const px = draw.t.x * doc.width;
  const py = draw.t.y * doc.height;
  const middle = { x: m.a * px + m.c * py + m.e, y: m.b * px + m.d * py + m.f };
  // Turned in the frame's own axes, the eye that many frame heights away, and seen as the canvas has the frame (and as
  // a camera in front turns and zooms it).
  const warp = tiltWarp(middle, tilt, tilt.perspective * doc.height, { width, height }, tiltAxes(m, draw.camera));
  const finisher = options.finish === undefined ? (sharedFinisher ??= createFinisher()) : options.finish;
  const pass: FinishPass = { style: STYLE_OFF, grade: null, project: { width: doc.width, height: doc.height }, scale: width / doc.width, time: frame / doc.fps, warp };
  const seen = finisher?.(layer.canvas, width, height, pass) ?? layer.canvas;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(seen, 0, 0);
  ctx.setTransform(m);
  return true;
}

// The axes a tilt is turned in, on the canvas: the frame's as the canvas has it (m), and under a camera that moves the
// clip, the frame as that camera's roll and zoom at the clip's depth turn and enlarge it, as a frame turned on its
// canvas would show the tilt. The clip's place already has the camera's move in it, so the tilt is seen as the frame
// with no camera would be, moved whole by the camera.
function tiltAxes(m: Axes, camera?: Axes): Axes {
  if (!camera) return { a: m.a, b: m.b, c: m.c, d: m.d };
  return { a: m.a * camera.a + m.c * camera.b, b: m.b * camera.a + m.d * camera.b, c: m.a * camera.c + m.c * camera.d, d: m.b * camera.c + m.d * camera.d };
}

// Where a point of a clip lands on the canvas once it is tilted: placed is the clip's own pixels to the canvas, flat,
// and frame the frame's (the canvas's transform), whose axes it is turned in. A point behind the eye is taken where
// it lies flat (for measuring, not drawing).
function tiltedPoint(placed: Matrix, frame: Axes, tilt: { x: number; y: number; perspective: number }, eye: number, x: number, y: number): { x: number; y: number } {
  const flat = applyTo(placed, x, y);
  if (tilt.x === 0 && tilt.y === 0) return flat;
  return project(tiltMatrix(applyTo(placed, 0, 0), tilt, eye, frame), flat.x, flat.y) ?? flat;
}

// A light: its glows and motes are painted on a layer of their own, where they add up as light does ("lighter"), and
// that layer joins the frame once, with the opacity and blend the frame already carries for the clip. Without a
// layer it is drawn straight onto the frame, each part at the clip's opacity and with its blend.
function drawLit(ctx: Ctx2D, doc: TimelineDoc, clip: LightClip, frame: number, draw: { t: Transform; alpha: number }, options: DrawOptions): void {
  const layer = paintOnLayer(ctx, options, "light", (target) => {
    target.globalCompositeOperation = "lighter";
    drawLight(target, doc, clip, frame, draw.t);
  });
  if (layer) joinLayer(ctx, layer);
  else drawLight(ctx, doc, clip, frame, draw.t, draw.alpha);
}

// A nest: its tracks are drawn together, at the frame of its own timeline that shows now, on a layer of their own
// with nothing behind them; that layer is then the nest's picture, and is placed, faded, coloured and masked as any
// picture is. Its clips' media is asked for under their nested names (nestTracks). With no layer to draw on, the
// nest draws nothing.
// This is the first half: the picture, good until the next nest is drawn. Null with no layer to draw it on.
function nestPicture(ctx: Ctx2D, doc: TimelineDoc, nest: NestClip, frame: number, options: DrawOptions, frameTransform: DOMMatrix): ResolvedSource | null {
  const { width, height } = ctx.canvas;
  const layer = (options.makeLayer ?? defaultLayer)(width, height, "nest");
  if (!layer) return null;
  layer.save();
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, width, height);
  layer.setTransform(frameTransform);
  layer.globalAlpha = 1;
  layer.globalCompositeOperation = "source-over";
  const inner: TimelineDoc = { ...doc, tracks: nestTracks(nest), captions: undefined };
  drawTracks(layer, inner, nestFrame(nest, frame), { ...options, hideClipId: undefined, hideCue: undefined }, options.resolveFont ?? defaultResolveFont);
  layer.restore();
  return { image: layer.canvas as CanvasImageSource, width, height };
}

// And the second: the nest's picture placed as the nest is.
function drawNest(ctx: Ctx2D, doc: TimelineDoc, nest: NestClip, frame: number, options: DrawOptions, picture: ResolvedSource | null): void {
  if (!picture) return;
  // From here on it is a picture like any other: one that fills the frame.
  const asPicture = { ...nest, type: "image", assetId: nest.id, in: 0, speed: 1, volume: 0 } as unknown as MediaClip & { type: "image" };
  drawMedia(ctx, doc, asPicture, frame, { ...options, resolveSource: () => picture });
}

// The share of a frame a clip's shutter is open: 0 for one with no motion blur.
const shutterOpen = (clip: Clip): number => ("motionBlur" in clip ? (clip.motionBlur ?? 0) : 0);

// The two clips of a push travel edge to edge, and a motion blur fades each of them out at that edge: the old one
// from solid to nothing, the new one over it from nothing to solid. Half and half of each still leaves a quarter of
// whatever is under the pair showing, a dim stripe along the line between them. So, with motion blur on either, the
// old clip is first laid plain under the strip the line crosses while the shutter is open, placed as it was at the
// moment of that time when it reached across all of the strip: what shows through the two fading edges is then the
// old clip and not what is under it. Only that strip is drawn, so the floor shows nowhere else. Null with no motion
// blur on either, or when the line does not move while the shutter is open. strip: x, y, width and height on the
// frame, in project pixels. t: where the old clip is placed for it. coming: the clip pushing in, as drawn. open: the
// wider of the two clips' shutters, a push's own included (moveShutter). placeAt: where the old clip is at a moment,
// as the camera shows it under one. Under a camera that moves both, `through` is its move of the line at this frame,
// which the strip is laid through; a push laid on the frame (two camera moves) has its line on the frame itself.
type Floor = { strip: [x: number, y: number, width: number, height: number]; t: Transform; through?: Matrix };
function pushFloor(doc: TimelineDoc, coming: Clip, frame: number, open: number, placeAt: (moment: number) => Transform, through?: Matrix): Floor | null {
  if (open <= 0) return null;
  const opening = pushSeam(coming, doc, frame - open / 2, frame);
  const closing = pushSeam(coming, doc, frame + open / 2, frame);
  if (!opening || !closing || opening.at === closing.at) return null;
  // The line runs ahead of the new clip, so the old one reaches furthest where the line has gone least far.
  const furthest = (closing.at - opening.at) * opening.toward >= 0 ? frame - open / 2 : frame + open / 2;
  const from = Math.min(opening.at, closing.at);
  const size = Math.abs(closing.at - opening.at);
  const t = placeAt(furthest);
  const strip: Floor["strip"] = opening.horizontal ? [from, 0, size, doc.height] : [0, from, doc.width, size];
  return through ? { strip, t, through } : { strip, t };
}

// Set while an outgoing clip and its floor are painted on the "seam" layer: a push inside a nest that is that clip
// lays no floor of its own there, since the two would need the one layer.
let seaming = false;

// The outgoing clip of a push, with its floor laid under it. A clip drawn solid and in the normal blend is drawn
// straight on the frame, the floor first: where the two overlap the clip covers its own floor exactly. One that is
// see-through or blended would be drawn twice over in the strip, more solid or blended twice there, so it and its
// floor are painted solid together on a layer of their own ("seam"), which joins the frame once with the clip's
// opacity and blend. With no layer to be had, it is drawn without its floor rather than twice.
function drawFloored(
  ctx: Ctx2D,
  doc: TimelineDoc,
  tail: Clip,
  frame: number,
  draw: { t: Transform; alpha: number; text: TextLook; blur?: number; shutter?: Shutter | null; camera?: Axes },
  floor: Floor,
  options: DrawOptions,
  resolveFont: (family: string) => string,
): void {
  const lay = (target: Ctx2D, clip: Clip, alpha: number) => {
    target.save();
    const m = floor.through && target.getTransform();
    if (floor.through) target.transform(floor.through.a, floor.through.b, floor.through.c, floor.through.d, floor.through.e, floor.through.f);
    target.beginPath();
    target.rect(...floor.strip);
    target.clip();
    if (m) target.setTransform(m);
    drawClip(target, doc, clip, frame, { t: floor.t, alpha, text: PLAIN_TEXT, camera: draw.camera }, options, resolveFont);
    target.restore();
  };
  const composite = tail.type === "placeholder" || tail.type === "adjustment" ? null : compositeOf(tail.blend);
  if (draw.alpha >= 1 && !composite) {
    lay(ctx, tail, floor.t.opacity);
    drawClip(ctx, doc, tail, frame, draw, options, resolveFont);
    return;
  }
  const layer = seaming ? null : layerFor(ctx, options, "seam");
  if (!layer) {
    drawClip(ctx, doc, tail, frame, draw, options, resolveFont);
    return;
  }
  // On the layer both are solid and in the normal blend: the join gives them the clip's own, once.
  const plain = { ...tail, blend: undefined } as Clip;
  paintOn(ctx, layer, (target) => {
    seaming = true;
    try {
      lay(target, plain, 1);
      drawClip(target, doc, plain, frame, { ...draw, alpha: 1 }, options, resolveFont);
    } finally {
      seaming = false;
    }
  });
  joinLayer(ctx, layer, { alpha: draw.alpha, composite });
}

// One clip of a push and how it is drawn at this frame, as drawClip takes it. pane: for a push laid on the frame
// (drawTracks), the frame-sized box the clip is cut to at a moment, in project pixels.
type Rect = [x: number, y: number, width: number, height: number];
type PushPart = { clip: Clip; draw: { t: Transform; alpha: number; text: TextLook; blur?: number; wipe?: Wipe; shutter?: Shutter | null; camera?: Axes }; pane?: (moment: number) => Rect };

// A push and its blur. The clip going out and the clip coming in travel edge to edge as one picture, so they are
// smeared as one: both painted together at each moment of the shutter, added up on one layer, the gaps between the
// copies filled, and that joins the frame once. Each smeared on its own, the two would fade out against each other
// along the line between them, and what is under the pair would show through there (a sharp floor laid under the
// line, drawFloored, shows its own sharp picture there instead). For two videos or images drawn alike (the same
// opacity and blend) with nothing else on them this frame (no blur, wipe or tilt). False for any other pair, when
// neither moves a canvas pixel, or with no layers: the caller then draws them apart.
function drawPushed(ctx: Ctx2D, doc: TimelineDoc, frame: number, parts: [PushPart, PushPart], options: DrawOptions, resolveFont: (family: string) => string): boolean {
  if (smearing) return false;
  const alike = parts.every(({ clip, draw }) => (clip.type === "video" || clip.type === "image") && draw.shutter && !draw.blur && !draw.wipe && !turnedAt(clip, frame));
  const [out, coming] = parts;
  const blendOf = (clip: Clip) => (clip.type === "placeholder" || clip.type === "adjustment" ? null : compositeOf(clip.blend));
  if (!alike || out.draw.alpha !== coming.draw.alpha || blendOf(out.clip) !== blendOf(coming.clip)) return false;
  const boxes = parts.map(({ clip, draw }) => motionBox(doc, clip, frame, draw.t, options));
  if (boxes.some((box) => !box)) return false;
  // One shutter for the pair: the wider of the two.
  const from = Math.min(out.draw.shutter!.from, coming.draw.shutter!.from);
  const to = Math.max(out.draw.shutter!.to, coming.draw.shutter!.to);
  const m = ctx.getTransform();
  const onCanvas: Matrix = { a: m.a, b: m.b, c: m.c, d: m.d, e: m.e, f: m.f };
  // Where each clip's corners are on the canvas at a moment, the old clip's first.
  const cornersAt = (moment: number) => parts.flatMap(({ draw }, i) => cornersOf(boxes[i]!.box).map(([x, y]) => applyTo(multiply(onCanvas, placement(draw.shutter!.at(moment), doc)), x, y)));
  const [opening, now, closing] = [cornersAt(from), cornersAt(frame), cornersAt(to)];
  const travel = Math.max(...now.map((p, c) => Math.hypot(p.x - opening[c].x, p.y - opening[c].y) + Math.hypot(closing[c].x - p.x, closing[c].y - p.y)));
  if (!(travel >= 1)) return false;
  const one = layerFor(ctx, options, "motion");
  const sum = one && layerFor(ctx, options, "motion-spread");
  if (!one || !sum) return false;
  const { width, height } = ctx.canvas;
  // Two pictures that fill or pass the frame: painted afresh at each moment, as many as for one such picture.
  const count = Math.min(MOTION_PAINTS_MAX, Math.max(2, Math.ceil(travel / MOTION_GAP)));
  const moments = Array.from({ length: count }, (_, i) => from + ((to - from) * (i + 0.5)) / count);
  sum.save();
  sum.setTransform(1, 0, 0, 1, 0, 0);
  sum.clearRect(0, 0, width, height);
  sum.fillStyle = "#000000";
  moments.forEach((moment, i) => {
    paintOn(ctx, one, (layer) =>
      whileSmearing(() => {
        for (const { clip, draw, pane } of parts) {
          layer.save();
          if (pane) {
            layer.beginPath();
            layer.rect(...pane(moment));
            layer.clip();
          }
          placeClip(layer, doc, clip, frame, { t: draw.shutter!.at(moment), text: PLAIN_TEXT, alpha: 1, camera: draw.camera }, options, resolveFont);
          layer.restore();
        }
      }),
    );
    // Kept as a running average, as drawMoved keeps its copies.
    const share = 1 / (i + 1);
    if (i > 0) {
      sum.globalCompositeOperation = "destination-out";
      sum.globalAlpha = share;
      sum.fillRect(0, 0, width, height);
    }
    sum.globalCompositeOperation = "lighter";
    sum.globalAlpha = share;
    sum.drawImage(one.canvas, 0, 0);
  });
  sum.restore();
  const step = widestStep(moments.map(cornersAt));
  const smeared = step && step.gap > MOTION_GAP ? fillGaps(sum, one, step.move, step.gap, true) : sum;
  joinLayer(ctx, smeared, { alpha: out.draw.alpha, composite: blendOf(out.clip) });
  return true;
}

// A camera that moves a clip, and the clip's depth (above 0). until: the last frame the camera is read at, for an
// outgoing clip that plays on under a cut after its camera has ended: past it, the camera is as it was then.
type Lens = { camera: CameraClip; depth: number; until?: number };
// A place no camera moves.
const asItIs = (t: Transform): Transform => t;

// A smear as a camera draws it: its length and its way, in project pixels, through the camera's move (its zoom and
// roll; a pan moves a smear nowhere).
function smearThrough(smear: Smear, move: Matrix): Smear {
  return { dx: move.a * smear.dx + move.c * smear.dy, dy: move.b * smear.dx + move.d * smear.dy };
}

// Draws in project pixels and never reads the canvas size: a caller that wants a smaller canvas scales the context first.
export function drawFrame(ctx: Ctx2D, doc: TimelineDoc, frame: number, options: DrawOptions = {}): void {
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, doc.width, doc.height);
  drawTracks(ctx, doc, frame, options, options.resolveFont ?? defaultResolveFont);
}

// Everything a project's tracks draw at a frame, over whatever the context holds: the frame's black for a project,
// nothing for a nest's own tracks.
function drawTracks(ctx: Ctx2D, doc: TimelineDoc, frame: number, options: DrawOptions, resolveFont: (family: string) => string): void {
  // Captions sit at their track's place in the stack: after the clips on tracks before it, before those after it.
  const captionAt = captionsShow(doc) ? doc.tracks.findIndex((t) => t.kind === "caption") : -1;
  let captionsDrawn = captionAt < 0;
  // An adjustment layer is worked in at its own track's place: after everything on the tracks before it.
  const layers = adjustmentsAt(doc, frame);
  let nextLayer = 0;
  const place = (track: Track) => doc.tracks.indexOf(track);
  const reach = (trackAt: number) => {
    if (!captionsDrawn && trackAt > captionAt) {
      drawCaptions(ctx, doc, frame, resolveFont, options.hideCue);
      captionsDrawn = true;
    }
  };
  const adjustUpTo = (trackAt: number) => {
    while (nextLayer < layers.length && place(layers[nextLayer].track) < trackAt) {
      const layer = layers[nextLayer++];
      reach(place(layer.track));
      if (layer.clip.id !== options.hideClipId) drawAdjustment(ctx, doc, layer.clip, frame, options);
    }
  };
  // With motion blur, a clip's shutter is open for that share of a frame, half of it before the frame and half after.
  // at: where the clip is placed at a moment in that time. moving: the shutter a push or a custom slide gives the clip
  // while it runs (moveShutter), which a narrower one of the clip's own gives way to. build: a text's custom way in or
  // out of the whole text at a moment (Shutter's build).
  const shutterOf = (clip: Clip, at: (moment: number) => Transform, moving = 0, build?: (moment: number) => Build | undefined): Shutter | null => {
    const open = Math.max(shutterOpen(clip), moving);
    if (!(open > 0)) return null;
    return build ? { from: frame - open / 2, to: frame + open / 2, at, build } : { from: frame - open / 2, to: frame + open / 2, at };
  };
  // Whether the two clips of a push are smeared as one picture (drawPushed): two videos or images, neither tilted, at
  // one opacity and in one blend. Only such a push has a shutter of its own (MOVE_SHUTTER). Drawn apart, each would
  // fade out along the line between them, over what is under the pair or over the sharp floor laid there, which then
  // shows its own sharp picture through the two, so a pair that cannot be one is drawn as it always was: sharp, unless
  // a clip's own motion blur asks. tail: the clip pushed out; coming: the clip pushing in, as drawn.
  const pushedAsOne = (tail: Clip, coming: Clip): boolean => {
    if ((tail.type !== "video" && tail.type !== "image") || (coming.type !== "video" && coming.type !== "image")) return false;
    if (turnedAt(tail, frame) || turnedAt(coming, frame) || compositeOf(tail.blend) !== compositeOf(coming.blend)) return false;
    const look = clipLook(coming, frame, doc);
    return tailLook(tail, coming, frame, doc).transform.opacity === look.transform.opacity * look.alpha;
  };
  // The cameras on at this frame: none in a project that has no camera, which pays nothing more for them.
  const cameras = camerasAt(doc.tracks, frame);
  // The camera that moves a clip on a track, and the clip's depth; null where none does (no camera in front of its
  // track, a kind of clip a camera never moves, or one pinned to the lens at depth 0).
  const lensOf = (track: Track, clip: Clip): Lens | null => {
    if (cameras.length === 0 || !takesDepth(clip)) return null;
    const camera = cameraOver(cameras, place(track));
    const depth = depthOf(clip);
    return camera && depth > 0 ? { camera, depth } : null;
  };
  // The camera an outgoing clip is seen through while it plays on under the cut: the one that was over its track on
  // its own last frame, as that camera is now while it is still on, and as it was on its own last frame once it has
  // ended (a camera that ends on the cut), so the shot keeps its framing to the end of the cut. A camera that starts
  // at the cut or later is not the shot's.
  const tailLensOf = (track: Track, clip: Clip): Lens | null => {
    if (!takesDepth(clip) || depthOf(clip) <= 0) return null;
    const camera = cameraOver(camerasAt(doc.tracks, clip.start + clip.duration - 1), place(track));
    return camera ? { camera, depth: depthOf(clip), until: camera.start + camera.duration - 1 } : null;
  };
  // A clip's place as the camera shows it at a moment of the frame: the camera's move at that moment (a camera that
  // holds jumps, as any clip does), laid over the clip's own place at that moment. So a motion blur sees the camera
  // move as it sees the clip move.
  const viewOf = (lens: Lens, moment: number) => {
    const [f, m] = lens.until === undefined ? [frame, moment] : [Math.min(frame, lens.until), Math.min(moment, lens.until)];
    return cameraView(lens.camera, transformAt(lens.camera, f, m), m, doc);
  };
  const seenBy = (lens: Lens | null): ((t: Transform, moment?: number) => Transform) => (lens ? (t, moment = frame) => throughCamera(t, viewOf(lens, moment), lens.depth, doc) : asItIs);
  const moveOf = (lens: Lens) => cameraMatrix(viewOf(lens, frame), lens.depth, doc);
  // The two shots of a push travel edge to edge. Seen through one camera move, or none, the push happens under it, as
  // anything it films moves. Seen through two (a camera that ends on the cut holds the old shot's framing, one that
  // starts at it frames the new shot, two depths under one camera), they would slide by different amounts and part or
  // cover each other. So such a push is laid on the frame: each shot as its own camera frames it, slid across the
  // frame by the push, and cut to its own frame-sized pane, so the two always meet on the one line.
  const oneMove = (a: Lens | null, b: Lens | null) => (!a && !b) || (!!a && !!b && a.camera.id === b.camera.id && a.depth === b.depth && (a.until === undefined || a.until >= frame));
  const slid = (t: Transform, move: { dx: number; dy: number }): Transform => ({ ...t, x: t.x + move.dx, y: t.y + move.dy });
  // A shot's frame-sized pane, slid by a push, in project pixels; and every pane it passes through while its
  // shutter is open, as one box (a smear reaches that far).
  const paneOf = (move: { dx: number; dy: number }): Rect => [move.dx * doc.width, move.dy * doc.height, doc.width, doc.height];
  const panesOver = (pane: (moment: number) => Rect, shutter: Shutter | null | undefined): Rect => {
    const boxes = (shutter ? [shutter.from, frame, shutter.to] : [frame]).map(pane);
    const [x0, y0] = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1]))];
    return [x0, y0, Math.max(...boxes.map((b) => b[0] + b[2])) - x0, Math.max(...boxes.map((b) => b[1] + b[3])) - y0];
  };
  // Draws with the frame cut to a box, or as it is with none.
  const within = (box: Rect | null, paint: () => void) => {
    if (!box) return paint();
    ctx.save();
    ctx.beginPath();
    ctx.rect(...box);
    ctx.clip();
    try {
      paint();
    } finally {
      ctx.restore();
    }
  };
  const boxOf = (part: { pane?: (moment: number) => Rect; draw: { shutter?: Shutter | null } }) => (part.pane ? panesOver(part.pane, part.draw.shutter) : null);
  // An outgoing clip a push slides out, kept to be drawn with the clip pushing it (drawPushed), which comes next.
  let pushedOut: (PushPart & { floor: Floor; into: Clip }) | null = null;
  for (const { track, clip, tail, into } of drawnClips(doc, frame)) {
    if (layers.length > 0) adjustUpTo(place(track));
    if (!captionsDrawn && doc.tracks.indexOf(track) > captionAt) {
      drawCaptions(ctx, doc, frame, resolveFont, options.hideCue);
      captionsDrawn = true;
    }
    if (clip.id === options.hideClipId) continue;
    if (tail) {
      // Under the clip that blends from it the outgoing clip plays on, solid: its own out-transition belongs to the
      // cut, not the blend. What the new clip's transition asks of it (a blur, a push's slide) is all that changes it.
      const coming = into ? asDrawn(track, into) : clip;
      const lens = tailLensOf(track, clip);
      const comingLens = lensOf(track, coming);
      const seen = seenBy(lens);
      const onFrame = !oneMove(lens, comingLens) && !!pushMoves(coming, doc, frame);
      // Where it is at a moment of the frame, as its camera shows it; on the frame, the push's slide comes after that.
      const placeAt = (moment: number): Transform =>
        onFrame ? slid(seen(transformAt(clip, frame, moment), moment), pushMoves(coming, doc, moment, frame)!.out) : seen(tailLook(clip, coming, frame, doc, moment).transform, moment);
      const under = tailLook(clip, coming, frame, doc);
      const t = onFrame ? placeAt(frame) : seen(under.transform);
      const pushing = tailShutter(coming, frame);
      const pushed = pushing > 0 && pushedAsOne(clip, coming) ? pushing : 0;
      const shutter = shutterOf(clip, placeAt, pushed);
      const draw = { t, alpha: t.opacity, text: PLAIN_TEXT, blur: under.blur, shutter, camera: lens ? moveOf(lens) : undefined };
      const pane = onFrame ? (moment: number) => paneOf(pushMoves(coming, doc, moment, frame)!.out) : undefined;
      // The line between the two lies where the clip pushing in has it, as the camera that moves both shows it.
      const open = Math.max(shutterOpen(clip), pushed, shutterOpen(coming));
      const floor = pushFloor(doc, coming, frame, open, placeAt, !onFrame && comingLens ? moveOf(comingLens) : undefined);
      // A push that moves while the shutter is open waits for the clip pushing in, which comes next, to be drawn with it.
      if (floor && into && into.id !== options.hideClipId) pushedOut = { clip, draw, floor, into, pane };
      else within(boxOf({ pane, draw }), () => (floor ? drawFloored(ctx, doc, clip, frame, draw, floor, options, resolveFont) : drawClip(ctx, doc, clip, frame, draw, options, resolveFont)));
      continue;
    }
    const shown = asDrawn(track, clip);
    const look = clipLook(shown, frame, doc);
    const lens = lensOf(track, clip);
    const seen = seenBy(lens);
    // The clip a push pushes out, and whether the two are seen through two camera moves (the push laid on the frame).
    const before = pushMoves(shown, doc, frame) ? tailAt(track, clip, frame) : null;
    const onFrame = !!before && !oneMove(tailLensOf(track, before), lens);
    // Where it is at a moment of the frame, as its camera shows it; on the frame, the push's slide comes after that.
    const placeAt = (moment: number): Transform => {
      const at = clipLook(shown, frame, doc, moment).transform;
      if (!onFrame) return seen(at, moment);
      const move = pushMoves(shown, doc, moment, frame)!.in;
      return slid(seen(slid(at, { dx: -move.dx, dy: -move.dy }), moment), move);
    };
    const t = onFrame ? placeAt(frame) : seen(look.transform);
    // The camera's move at the clip's depth: its roll and zoom, which a tilt is seen through.
    const camera = lens ? moveOf(lens) : undefined;
    // A whip is smeared along its move as the camera draws it: longer for a zoom in, turned with its roll.
    const smear = look.smear && camera ? smearThrough(look.smear, camera) : look.smear;
    // A text's custom way in may move the whole of its letters inside its place: that is read at each moment too.
    const build =
      shown.type === "text"
        ? (moment: number) => {
            const at = clipLook(shown, frame, doc, moment).build;
            return at?.by === "clip" ? at : undefined;
          }
        : undefined;
    // A push's own shutter only where the clip it pushes out goes with it as one picture.
    const opens = before && !pushedAsOne(before, shown) ? 0 : moveShutter(shown, frame);
    const shutter = look.smear ? null : shutterOf(clip, placeAt, opens, build);
    const draw = { t, alpha: t.opacity * look.alpha, text: look, smear, blur: look.blur, wipe: look.wipe, shutter, camera };
    const pane = onFrame ? (moment: number) => paneOf(pushMoves(shown, doc, moment, frame)!.in) : undefined;
    // The clip pushing in, with the one it pushes out: as one picture where they can be, else the old one on its floor.
    const pair = pushedOut?.into === clip ? pushedOut : null;
    pushedOut = null;
    if (!pair || !drawPushed(ctx, doc, frame, [pair, { clip, draw, pane }], options, resolveFont)) {
      if (pair) within(boxOf(pair), () => drawFloored(ctx, doc, pair.clip, frame, pair.draw, pair.floor, options, resolveFont));
      within(boxOf({ pane, draw }), () => drawClip(ctx, doc, clip, frame, draw, options, resolveFont));
    }
    if (look.dip && look.dip.alpha > 0) {
      ctx.save();
      ctx.globalAlpha = look.dip.alpha;
      // A flash adds its colour to the frame, as light would.
      if (look.dip.add) ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = look.dip.color;
      ctx.fillRect(0, 0, doc.width, doc.height);
      ctx.restore();
    }
  }
  // The clip pushing in always comes right after the one it pushes out; were it ever not drawn, the old one still is.
  const left = pushedOut;
  if (left) within(boxOf(left), () => drawFloored(ctx, doc, left.clip, frame, left.draw, left.floor, options, resolveFont));
  if (layers.length > 0) adjustUpTo(Infinity);
  if (!captionsDrawn) drawCaptions(ctx, doc, frame, resolveFont, options.hideCue);
}
