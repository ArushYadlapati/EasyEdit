"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { cx } from "@/components/ui/cx";
import { boardPlace } from "@/lib/editor/camera";
import { toOverlay, type PreviewSurface } from "@/lib/editor/canvas-geometry";
import { makeFontResolver } from "@/lib/editor/fonts";
import { findClip, viewDoc } from "@/lib/editor/store";
import { LIMITS } from "@/lib/limits";
import { TEXT_BOX_WIDTH, lineHeightOf } from "@/lib/render/text-layout";
import { stretchOf } from "@/lib/timeline";
import { textAt } from "@/lib/timeline/keyframes";
import { useEditor, useEditorStore } from "./context";
import { useTextMeasure } from "./text-measure";
import { useTextField } from "./use-field-gesture";

// Type smaller than this is hard to read and to place a caret in, so the box never shows less; it widens in step,
// so the lines still break where the drawn ones do.
const MIN_FONT_PX = 13;

// A box for a text that is not wrapped is this many pixels wider than its widest line, so a letter the page draws a
// hair wider than the canvas measured it never falls outside.
const UNWRAPPED_SLACK_PX = 2;

// Where the box sits and how its text looks, in the overlay's pixels: its centre is the clip's centre, turned and
// stretched as the clip is at the playhead, keyframes included. wrap: whether its lines wrap at the box's width.
// along: how far the box is moved along its own lines, for an unwrapped line that runs on past the wrapping box.
type Place = {
  left: number;
  top: number;
  width: number;
  wrap: boolean;
  along: number;
  fontSize: number;
  turn: number;
  stretch: number;
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  underline: boolean;
  letterSpacing: number;
  lineHeight: number;
  color: string;
  align: "left" | "center" | "right";
};

// Overlay pixels are kept to two decimals, so the same place always reads the same.
const px = (v: number) => Math.round(v * 100) / 100;

// The box a text clip is typed in on the preview, laid over the drawn text (which the preview leaves out meanwhile) in
// its font, size, weight, colour and alignment, turned and stretched with it, showing the whole text whatever its crop.
// It opens with the caret at the end. Escape, Cmd/Ctrl+Enter or leaving it saves one "text edit" and closes it; a plain
// Enter adds a line. Closed by a key, focus goes back to what had it before the box opened. It lives in the preview's
// overlay, which leaves presses inside it alone.
export function CanvasTextEditor({ clipId, surface }: { clipId: string; surface: PreviewSurface }): ReactNode {
  const store = useEditorStore();
  const ref = useRef<HTMLTextAreaElement>(null);
  const before = useRef<Element | null>(null);
  const closed = useRef(false);
  const [placed] = useState(() => createStore<{ place: Place | null }>(() => ({ place: null })));
  const place = useStore(placed, (s) => s.place);
  const shown = useEditor((s) => {
    const clip = findClip(viewDoc(s), clipId)?.clip;
    return clip?.type === "text" ? clip.text : "";
  });
  const text = useTextField(store, clipId, "text", shown, { escapeSaves: true, enterAddsLine: true });
  const measure = useTextMeasure();

  // Worked out whenever the preview draws or its board moves. Until the canvas is measured it is not placed, and a clip
  // that is not there keeps the last place.
  useLayoutEffect(() => {
    const resolveFont = makeFontResolver((name) => getComputedStyle(document.documentElement).getPropertyValue(name));
    const refresh = () => {
      const overlay = ref.current?.parentElement;
      const view = surface.view();
      const state = store.getState();
      const doc = viewDoc(state);
      const saved = findClip(doc, clipId)?.clip;
      if (!overlay || !view || saved?.type !== "text") return;
      // As it stands at the playhead: where the preview draws it, a camera in front included (found by the clip the
      // document holds), and the keyed room between its letters.
      const t = boardPlace(doc, saved, state.playhead);
      const clip = textAt(saved, state.playhead);
      const at = toOverlay(view, overlay.getBoundingClientRect(), { x: t.x * doc.width, y: t.y * doc.height });
      const fontSize = clip.style.fontSize * view.k * t.scale;
      const shownSize = Math.max(fontSize, MIN_FONT_PX);
      // The box's pixels to a project pixel of the text, at the size the box shows it.
      const unit = shownSize / clip.style.fontSize;
      const box = TEXT_BOX_WIDTH * doc.width * unit;
      // A text that is not wrapped is typed on one line too: the box is as wide as its widest line where that is
      // wider than the wrapping box, and is moved so the line still starts, or ends, where its alignment draws it.
      const wrap = clip.style.wrap !== false;
      const widest = wrap ? 0 : Math.max(0, ...clip.text.split(/\r?\n/).map((line) => measure(clip, line))) * unit + UNWRAPPED_SLACK_PX;
      const width = Math.max(box, widest);
      const next: Place = {
        left: px(at.x),
        top: px(at.y),
        width: px(width),
        wrap,
        along: px(clip.style.align === "left" ? (width - box) / 2 : clip.style.align === "right" ? (box - width) / 2 : 0),
        fontSize: px(shownSize),
        turn: t.rotation,
        stretch: stretchOf(t),
        fontFamily: resolveFont(clip.style.fontFamily),
        fontWeight: clip.style.fontWeight,
        italic: clip.style.italic ?? false,
        underline: clip.style.underline ?? false,
        // The room between letters grows with the size the box shows the text at.
        letterSpacing: px((clip.style.letterSpacing ?? 0) * shownSize),
        lineHeight: lineHeightOf(clip.style),
        color: clip.style.color,
        align: clip.style.align,
      };
      if (JSON.stringify(placed.getState().place) !== JSON.stringify(next)) placed.setState({ place: next });
    };
    refresh();
    return surface.onChange(refresh);
  }, [surface, store, clipId, placed, measure]);

  // Opens with the caret at the end, or with all of it selected for new text from the Text tool, remembering what had
  // focus.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement !== el) before.current = document.activeElement;
    el.focus({ preventScroll: true });
    el.setSelectionRange(store.getState().textEditSelectAll ? 0 : el.value.length, el.value.length);
  }, [store]);

  // As tall as its lines, after every change.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  });

  function close(byKey: boolean) {
    if (closed.current) return;
    closed.current = true;
    const back = before.current;
    if (byKey && back instanceof HTMLElement && back.isConnected) back.focus();
    store.getState().setTextEdit(null);
  }

  return (
    <textarea
      ref={ref}
      data-canvas-text-editor
      aria-label="Edit text"
      rows={1}
      maxLength={LIMITS.textClipChars}
      value={text.value}
      onChange={(event) => text.change(event.target.value)}
      onKeyDown={(event) => {
        if (text.onKeyDown(event)) close(true);
      }}
      onBlur={() => {
        if (closed.current) return;
        text.save();
        // Leaving the window is not a click away: what was typed is saved, and the box stays open for the return.
        if (!document.hasFocus()) return;
        close(false);
      }}
      className={cx(
        "absolute m-0 resize-none overflow-hidden border-0 bg-transparent p-0 select-text",
        // A text that is not wrapped keeps each typed line on one line here too.
        place?.wrap === false ? "whitespace-pre" : "whitespace-pre-wrap wrap-anywhere",
        "outline outline-ed-accent",
        place === null && "opacity-0",
      )}
      style={
        place
          ? {
              left: place.left,
              top: place.top,
              width: place.width,
              fontSize: place.fontSize,
              fontFamily: place.fontFamily,
              fontWeight: place.fontWeight,
              fontStyle: place.italic ? "italic" : "normal",
              textDecoration: place.underline ? "underline" : "none",
              letterSpacing: place.letterSpacing,
              lineHeight: place.lineHeight,
              color: place.color,
              textAlign: place.align,
              transform: `translate(-50%, -50%) rotate(${place.turn}deg) scaleX(${place.stretch})${place.along === 0 ? "" : ` translateX(${place.along}px)`}`,
            }
          : undefined
      }
    />
  );
}
