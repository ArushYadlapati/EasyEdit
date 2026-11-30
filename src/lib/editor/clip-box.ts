import { cropRect, mediaSize, type LocalRect } from "@/lib/render/compositor";
import { fixedLines, linesRect, textRect, type TextMeasures } from "@/lib/render/text-layout";
import { widestSpacing } from "@/lib/timeline/keyframes";
import type { TextSpan } from "@/lib/timeline";
import { lightBox } from "@/lib/timeline/lights";
import { stretchOf } from "@/lib/timeline/presets";
import { shapeBox } from "@/lib/timeline/shapes";
import type { Clip, FrameSize, MediaClip, PlaceholderClip, TextClip, TimelineDoc } from "@/lib/timeline";

// What a clip's box is measured with: the picture size of a video or image (null when it is not known, so the
// placeholder's whole frame), and the width of a line of text in the clip's font.
export type Sizer = {
  source(clip: MediaClip): { width: number; height: number } | null;
  measure(clip: TextClip, s: string): number;
  // The same in a styled span's look (bolder, slanted). Without it a text with spans is boxed as if it had none.
  measureSpan?(clip: TextClip, s: string, span: TextSpan | null): number;
  // A string's width in a CSS font, for the captions' lines, and the font family as the canvas names it. Without
  // measureFont a character is taken as 0.55 of the size.
  measureFont?(font: string, s: string): number;
  resolveFont?(family: string): string;
};

// The least share of a clip's width or height a crop typed or dragged by hand leaves showing.
export const CROP_MIN_SHOWN = 0.05;

// A clip's box as the preview draws it, from its centre, before scale, stretch and rotation: the whole picture or
// text box, and the part the crop keeps. Audio has none, nor has a light that fills the frame.
export function clipRects(doc: TimelineDoc, clip: Clip, sizer: Sizer): { full: LocalRect; kept: LocalRect } | null {
  // Sound, an adjustment layer, captions and a camera have no box of their own on the frame.
  if (clip.type === "audio" || clip.type === "adjustment" || clip.type === "caption" || clip.type === "camera" || (clip.type === "placeholder" && clip.accepts === "audio")) return null;
  // A light is not a picture with sides. One with a source has a box round that source; one that fills the frame has
  // none. Neither takes a crop.
  if (clip.type === "light") {
    const box = lightBox(clip, doc);
    return box && { full: box, kept: box };
  }
  const full =
    clip.type === "text"
      ? textBox(doc, clip, sizer)
      : clip.type === "placeholder" || clip.type === "nest"
        ? centred(doc) // an empty slot, and a nest's picture, is as large as the frame before its transform
        : clip.type === "shape"
          ? shapeBox(clip) // a shape takes no crop
          : centred(mediaSize(doc, clip, sizer.source(clip)));
  return { full, kept: clip.type === "shape" ? full : cropRect(full, clip.transform.crop) };
}

// A text's box as it is drawn. A text whose letter spacing is keyed has its lines broken once, at the widest its
// keyframes reach, and is measured as it stands (the clip handed in carries the spacing of the frame it is shown at).
function textBox(doc: TimelineDoc, clip: TextClip, sizer: Sizer): LocalRect {
  const measures = (as: TextClip): TextMeasures => ({
    measure: (s) => sizer.measure(as, s),
    styled: sizer.measureSpan ? (s, span) => sizer.measureSpan!(as, s, span) : undefined,
  });
  const now = measures(clip);
  const widest = clip.style.wrap === false ? null : widestSpacing(clip);
  return widest === null ? textRect(clip, doc.width, now.measure, now.styled) : linesRect(clip, fixedLines(clip, widest, doc.width, measures), now.measure);
}

const centred = ({ width, height }: { width: number; height: number }): LocalRect => ({
  left: -width / 2,
  top: -height / 2,
  right: width / 2,
  bottom: height / 2,
});

// The box an empty slot occupies on the frame, in frame pixels, before its rotation: the whole frame sized by the
// clip's scale and stretch around its position. The canvas overlay draws and hit-tests this box.
export function placeholderBox(clip: PlaceholderClip, frame: FrameSize): { x: number; y: number; w: number; h: number } {
  const t = clip.transform;
  const w = frame.width * t.scale * stretchOf(t);
  const h = frame.height * t.scale;
  return { x: t.x * frame.width - w / 2, y: t.y * frame.height - h / 2, w, h };
}
