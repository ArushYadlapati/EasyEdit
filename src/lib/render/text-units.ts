import type { TextClip, TextSpan } from "@/lib/timeline";
import { lettersWidth, type TextLine } from "./text-layout";

// A text cut into the pieces an animation moves on their own, each with where it is drawn and what it turns about.
// Only a text that is being built or taken apart is cut up; at rest it is drawn in whole lines.

// What a piece is: a whole line, a word, or one letter.
export type PieceBy = "line" | "word" | "letter";

// One character of a line as it is laid out. word: which of the text's words it is in, −1 for a space. span: the
// styled stretch it is in, if any.
export type PieceCell = { g: string; word: number; span?: TextSpan | null };

// A stretch of one line that is drawn in one go: it moves as one piece, in one font and one colour.
// x, y: where it is drawn from, left-aligned, in the clip's own pixels (before the move that takes back the room
// after a spaced line's last letter). width: its letters' own width. lit: it is in the word an emphasis lights.
// unit: which piece of the build it belongs to, counted from 0 in reading order. group: the pieces of one unit on one
// line turn and scale together, about (cx, cy), the middle of what they cover; a word cut across two lines is one
// unit in two groups. run: the stretch of its line that shares a span, which it is cut from. underX, under: where its
// underline starts and how far it runs, when it has one: from the piece (the run's first, from the run's start) on to
// where the next piece of its run starts, under the spaces between them, so the pieces' underlines together are the
// run's own.
export type TextPiece = {
  text: string;
  x: number;
  y: number;
  width: number;
  span: TextSpan | null;
  lit: boolean;
  unit: number;
  group: number;
  cx: number;
  cy: number;
  run: number;
  underX: number;
  under: number;
};

const textOf = (cells: readonly PieceCell[]) => cells.map((cell) => cell.g).join("");

// The pieces of a laid-out text. cells: each line's characters, in step with `lines`. measure: the width of some text
// in a span's look (null: the clip's own), with the room between letters counted as the canvas counts it.
// A letter is found by measuring the line up to and including it and taking its own width back off, so it sits where
// it sits in the whole line, kerning and letter spacing included. Spaces move with a line, and are left out between
// words and letters, where there is nothing of them to draw. count: how many units there are.
export function unitPieces(
  clip: TextClip,
  lines: readonly TextLine[],
  cells: readonly (readonly PieceCell[])[],
  by: PieceBy,
  litWord: number | null,
  measure: (text: string, span: TextSpan | null) => number,
): { pieces: TextPiece[]; count: number } {
  const { align } = clip.style;
  const pieces: TextPiece[] = [];
  // Units are named as they are met (a line's number, a word's, a letter's place) and numbered in that order.
  const numbered = new Map<string, number>();
  const unitOf = (name: string) => {
    let unit = numbered.get(name);
    if (unit === undefined) numbered.set(name, (unit = numbered.size));
    return unit;
  };
  let letters = 0;
  let group = -1;
  let runs = 0;
  lines.forEach((line, n) => {
    const all = cells[n] ?? [];
    const width = line.width ?? measure(line.text, null);
    let x = align === "left" ? line.x : align === "right" ? line.x - width : line.x - width / 2;
    let lastUnit = -1;
    let i = 0;
    while (i < all.length) {
      // A run: the stretch of the line from here that shares a span, measured and drawn in that span's font.
      const span = all[i].span ?? null;
      let end = i + 1;
      while (end < all.length && (all[end].span ?? null) === span) end++;
      const run = all.slice(i, end);
      const first = pieces.length;
      // Where each piece of this run starts in it, to end the last one's underline with the run.
      const starts: number[] = [];
      let k = 0;
      while (k < run.length) {
        const cell = run[k];
        const space = cell.word === -1;
        if (space && by !== "line") {
          k++;
          continue;
        }
        const lit = !space && litWord !== null && cell.word === litWord;
        let to = k + 1;
        if (by === "line") while (to < run.length && (run[to].word !== -1 && litWord !== null && run[to].word === litWord) === lit) to++;
        else if (by === "word") while (to < run.length && run[to].word === cell.word) to++;
        const text = textOf(run.slice(k, to));
        const unit = unitOf(by === "line" ? `l${n}` : by === "word" ? `w${cell.word}` : `c${letters++}`);
        if (unit !== lastUnit) group++;
        lastUnit = unit;
        const own = measure(text, span);
        const before = k === 0 ? 0 : measure(textOf(run.slice(0, to)), span) - own;
        const px = x + before;
        // The run's first piece carries the line under any spaces the run starts with.
        pieces.push({ text, x: px, y: line.y, width: lettersWidth(clip.style, text, own), span, lit, unit, group, cx: 0, cy: line.y, run: runs, underX: pieces.length === first ? x : px, under: 0 });
        starts.push(k);
        k = to;
      }
      for (let p = first; p < pieces.length; p++) {
        if (p + 1 < pieces.length) pieces[p].under = pieces[p + 1].x - pieces[p].underX;
        else {
          // The run's last piece: to the end of the run, as a whole run is underlined.
          const rest = textOf(run.slice(starts[p - first]));
          pieces[p].under = pieces[p].x - pieces[p].underX + lettersWidth(clip.style, rest, measure(rest, span));
        }
      }
      runs++;
      x += measure(textOf(run), span);
      i = end;
    }
  });
  // Each group turns about the middle of what its pieces cover.
  let from = 0;
  while (from < pieces.length) {
    let to = from + 1;
    while (to < pieces.length && pieces[to].group === pieces[from].group) to++;
    const cx = (pieces[from].x + pieces[to - 1].x + pieces[to - 1].width) / 2;
    for (let j = from; j < to; j++) pieces[j].cx = cx;
    from = to;
  }
  return { pieces, count: numbered.size };
}
