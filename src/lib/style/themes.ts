import type { StyleProfile } from "./types";

// Built-in themes: starting styles a space can pick on its Style page, or an agent can save for it with save_style,
// and then make its own (by adding its own videos, links and projects, or changing any field). Each is a style
// profile and notes for agents in the words a style keeps, so picking one is the same as filling those in by hand.
// None is named after a real brand, show or creator.

export type Theme = {
  id: string;
  name: string;
  blurb: string; // one line for the Style page
  profile: StyleProfile;
  notes: string; // what the fields can't say: type, motion, sound, what to avoid
};

export const THEMES: readonly Theme[] = [
  {
    id: "clean-documentary",
    name: "Clean documentary",
    blurb: "Calm, honest and clear. Real moments, natural colour, plain type.",
    profile: {
      summary: "Calm, honest videos that let real moments play out, with natural colour and plain, quiet type.",
      pace: "steady",
      shotSeconds: 3.5,
      captions: { on: true, look: "block", uppercase: false, position: "lower" },
      text: "light",
      music: "soft",
      transitions: "few",
      transitionKinds: ["crossfade", "dip"],
      look: "natural",
      voice: "Plain and warm. Let people speak for themselves.",
      always: ["Let a strong moment hold a beat longer than feels safe", "Name people and places with a small lower third"],
      never: ["Zoom or whip transitions", "Text that bounces or spins"],
    },
    notes:
      "Hard cuts almost everywhere; a slow crossfade only to pass time or change place. One sans font, sentence case, small and low in the frame. Music sits about 20 dB under voices and swells only between lines. Keep the room sound under every shot; never leave dead silence. Colour: match clips to each other before any look.",
  },
  {
    id: "high-energy",
    name: "High energy",
    blurb: "Fast, punchy cuts on the beat. Bold words, loud music, a clear peak.",
    profile: {
      summary: "Fast, punchy videos cut on the beat of loud music, with bold words on screen and one clear peak.",
      pace: "rapid",
      shotSeconds: 0.9,
      captions: { on: true, look: "word", uppercase: true, position: "middle" },
      text: "lots",
      music: "intense",
      transitions: "few",
      transitionKinds: ["whip", "zoom"],
      look: "vivid",
      voice: "Short, direct, a little loud.",
      always: ["Cut on bar lines of the music, faster at the peak", "Land the biggest shot on the song's hardest hit"],
      never: ["Two transitions in a row", "The same shot length three times running"],
    },
    notes:
      "Cut on the bars of the song (fetch it first), with 1-beat bursts only at the peak and longer holds before it. Use a whip or zoom transition at most once per section, on a hit. Big bold sans words, three or four at a time, held long enough to read. One riser into one impact per video. Vary shot lengths; never stack two effects on one clip.",
  },
  {
    id: "cinematic",
    name: "Cinematic",
    blurb: "Wide, slow and moody. Fades to black, a quiet build, a big title.",
    profile: {
      summary: "Slow, moody videos with wide shots, a quiet build and a big title, like a film's opening.",
      pace: "calm",
      shotSeconds: 4.5,
      captions: { on: false },
      text: "light",
      music: "intense",
      transitions: "few",
      transitionKinds: ["fade", "dip"],
      look: "moody",
      voice: "Few words, said slowly.",
      always: ["Open on the widest, quietest shot", "A beat of silence before the biggest moment"],
      never: ["Bright, saturated colour", "Text that slides or pops in"],
    },
    notes:
      "Long holds, cuts on movement, wide shots first and close shots for the peak. Titles: one font, spaced capitals, centred, fading in and out over about half a second, on black or over a dark shot. Colour: one look at about 70% strength across every clip. Music builds through the video; drop to silence for half a second to a second before the peak.",
  },
  {
    id: "minimal",
    name: "Minimal",
    blurb: "Simple and precise. Lots of space, one font, nothing extra.",
    profile: {
      summary: "Simple, precise videos with lots of space, one font and nothing extra on screen.",
      pace: "steady",
      shotSeconds: 2.8,
      captions: { on: true, look: "block", uppercase: false, position: "lower" },
      text: "light",
      music: "soft",
      transitions: "cuts",
      look: "fade",
      voice: "Short, calm, exact.",
      always: ["One idea per shot", "Text left-aligned in the same place every time"],
      never: ["More than one font", "Transitions other than a hard cut"],
    },
    notes:
      "Hard cuts only. One sans font in two sizes at most; small text with generous margins inside the safe area. Text fades in over a few frames and stays still. Soft music at a steady level; no sound effects. A gentle, slightly faded look; never saturated.",
  },
  {
    id: "retro",
    name: "Retro",
    blurb: "Warm, faded film colour, chunky type and a playful pace.",
    profile: {
      summary: "Playful videos with warm, faded film colour, chunky type and an easy pace.",
      pace: "quick",
      shotSeconds: 1.8,
      captions: { on: true, look: "bar", uppercase: true, position: "lower" },
      text: "light",
      music: "upbeat",
      transitions: "few",
      transitionKinds: ["slide", "dip"],
      look: "vintage",
      voice: "Friendly and a little nostalgic.",
      always: ["The same vintage look on every clip", "Chunky, rounded type"],
      never: ["Clean, modern white captions", "Fast whip transitions"],
    },
    notes:
      "Warm vintage look on every clip, at about 80% strength. Chunky display type, uppercase, with a box behind it. A slide transition between sections only. Upbeat music with a clear groove; cut on the beat but hold shots a bar or two.",
  },
  {
    id: "lo-fi-vlog",
    name: "Lo-fi vlog",
    blurb: "Casual and personal. Jump cuts, handheld shots, chatty captions.",
    profile: {
      summary: "Casual, personal videos: someone talking to camera with jump cuts, handheld b-roll and chatty captions.",
      pace: "quick",
      shotSeconds: 2.2,
      captions: { on: true, look: "karaoke", uppercase: false, position: "lower" },
      text: "light",
      music: "soft",
      transitions: "cuts",
      look: "warm",
      voice: "Chatty, honest, first person.",
      always: ["Cut the pauses out of talking", "B-roll of what they mention, for a few seconds at a time"],
      never: ["Polished title cards", "Music louder than the voice"],
    },
    notes:
      "Jump cuts in talking are fine; take out pauses over about 0.4 s (use the clip's quiet stretches) and keep a little breath either side. Punch in to about 115% on an emphasis now and then, never twice in a row. B-roll at most 6 s at a stretch. Soft music about 20 dB under the voice, ducked under speech.",
  },
  {
    id: "editorial",
    name: "Editorial",
    blurb: "Magazine-like. Strong type, clean frames, a confident rhythm.",
    profile: {
      summary: "Magazine-like videos with strong type over clean frames and a confident, even rhythm.",
      pace: "quick",
      shotSeconds: 2,
      captions: { on: true, look: "block", uppercase: false, position: "upper" },
      text: "lots",
      music: "upbeat",
      transitions: "few",
      transitionKinds: ["dip"],
      look: "drama",
      voice: "Confident and concise, like a headline.",
      always: ["Big headline type with one small line under it", "Frames with clean space for the words"],
      never: ["Emojis or stickers", "Text over busy parts of the frame"],
    },
    notes:
      "Two fonts at most: a strong display face for headlines and a plain sans for small lines. Headlines in sentence case, tight, held at least 2 s. Pick shots from the frame sheets that leave empty space for text. Even rhythm: most shots about the same length, a longer hold for the key image. A dip to black between chapters only.",
  },
  {
    id: "kinetic-type",
    name: "Kinetic type",
    blurb: "Words carry the video. Text timed to the voice or the beat.",
    profile: {
      summary: "Videos where the words carry it: big text timed to the voice or the beat, over simple pictures.",
      pace: "quick",
      shotSeconds: 1.5,
      captions: { on: true, look: "word", uppercase: true, position: "middle" },
      text: "lots",
      music: "upbeat",
      transitions: "cuts",
      look: "mono",
      voice: "Punchy, one idea at a time.",
      always: ["Each word or phrase lands on a beat or a spoken word", "One font, two weights"],
      never: ["Pictures busier than the words", "Text that keeps moving after it lands"],
    },
    notes:
      "Time each line to the speech (caption words) or to the beats of the song (fetch it). A line arrives with a short animation and then stays still until it leaves; exits quicker than entrances. One font, bold for the key word. Simple, dark or black-and-white pictures behind, so the words read.",
  },
];

export function themeById(id: string): Theme | undefined {
  return THEMES.find((theme) => theme.id === id);
}

// The notes a style keeps once a theme is picked: the space's own notes, without any theme's notes picked before (so
// two themes' rules never pile up and disagree), then this theme's, whole. Own notes too long to fit with it are cut
// at the end of a sentence.
export function notesWithTheme(current: string, theme: Theme, max: number): string {
  let own = current;
  for (const other of THEMES) own = own.replace(`${other.name}: ${other.notes}`, "").replace(other.notes, "");
  own = own.replace(/\n{3,}/g, "\n\n").trim();
  const added = own === "" ? theme.notes : `${theme.name}: ${theme.notes}`;
  const room = max - added.length - 2;
  if (own === "") return added.slice(0, max);
  if (own.length > room) {
    const cut = own.slice(0, Math.max(0, room));
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
    own = (end > 0 ? cut.slice(0, end + 1) : "").trim();
  }
  return own === "" ? added.slice(0, max) : `${own}\n\n${added}`;
}
