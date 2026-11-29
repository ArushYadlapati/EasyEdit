import type { AnalysisBrief, KeptAnalysis } from "@/lib/analysis/service";
import type { MediaAnalysis } from "@/lib/analysis/types";
import { MUSIC_LIMITS } from "@/lib/analysis/music";
import { timeAgo } from "@/lib/time-ago";

// What an agent reads about the inside of a video or song, from what the editor measured in it
// (src/lib/analysis): its shots and their times, a sheet of its frames, how its sound runs, and a song's beat, bars,
// parts and hardest hits. Plain text that stands alone: the sheet comes after it as a picture, which some clients drop.

const LIST_MAX = { shots: 80, bars: 160, quiet: 150, perSecond: 180 } as const;

const s2 = (n: number) => `${n.toFixed(2)}s`;
const span = (a: number, b: number) => `${a.toFixed(2)}–${b.toFixed(2)}s`;

export const NOT_MEASURED =
  "Not measured yet. The editor measures a space's videos and songs in the background while someone who can edit has any project of that space open; ask them to open the editor for a minute, then read it again. Until then, go by its name, event and length.";

// One short note for a list line: how many shots, a song's tempo, or that it isn't measured.
export function briefText(kind: "video" | "image" | "audio", brief: AnalysisBrief | undefined): string | null {
  if (kind === "image") return null;
  if (!brief) return "not measured yet";
  if (brief.failed) return "couldn't be measured";
  const parts: string[] = [];
  if (brief.shots !== null) parts.push(brief.shots === 1 ? "1 shot" : `${brief.shots} shots`);
  if (brief.bpm !== null) parts.push(`${Math.round(brief.bpm)} BPM`);
  return parts.length > 0 ? parts.join(", ") : "measured";
}

// The shots from the cut times: each one's start, end and length. A video with more cuts than are kept has only an
// even sample of them, so its spans aren't shots: they are listed as cut times instead.
function shotLines(picture: NonNullable<MediaAnalysis["picture"]>): string[] {
  if (picture.shots.count > picture.cuts.length + 1) {
    const shown = picture.cuts.slice(0, LIST_MAX.shots * 2).map((t) => t.toFixed(2));
    return [
      `  It has more cuts than are kept, so these are ${picture.cuts.length} of its ${picture.shots.count - 1} cuts, spread evenly through it; a stretch between two of them can hold several shots.`,
      `  Cut times (seconds): ${shown.join(" ")}${picture.cuts.length > shown.length ? " …" : ""}`,
    ];
  }
  const bounds = [0, ...picture.cuts, picture.seconds];
  const shots = bounds.slice(1).map((end, i) => ({ start: bounds[i], end }));
  const lines = shots.slice(0, LIST_MAX.shots).map((shot, i) => `  ${i + 1}. ${span(shot.start, shot.end)} (${(shot.end - shot.start).toFixed(2)}s)`);
  if (shots.length > LIST_MAX.shots) lines.push(`  …and ${shots.length - LIST_MAX.shots} more shots.`);
  return lines;
}

function colorLine(color: { brightness: number; saturation: number; warmth: number }): string {
  const bright = color.brightness < 0.3 ? "dark" : color.brightness > 0.65 ? "bright" : "mid-bright";
  const sat = color.saturation < 0.2 ? "muted" : color.saturation > 0.5 ? "vivid" : "moderately saturated";
  const warm = color.warmth > 0.15 ? "warm" : color.warmth < -0.15 ? "cool" : "neutral";
  return `Colour on average: ${bright}, ${sat}, ${warm} (brightness ${color.brightness}, saturation ${color.saturation}, warmth ${color.warmth}).`;
}

// The loudness second by second; a long file in steps of a few seconds (the loudest second of each).
function loudnessLine(perSecond: readonly number[]): string {
  if (perSecond.length === 0) return "";
  const step = Math.max(1, Math.ceil(perSecond.length / LIST_MAX.perSecond));
  const values: number[] = [];
  for (let i = 0; i < perSecond.length; i += step) values.push(Math.max(...perSecond.slice(i, i + step)));
  return step === 1 ? `Loudness each second, in dB: ${values.join(" ")}` : `Loudness every ${step} seconds (the loudest second of each), in dB: ${values.join(" ")}`;
}

function soundLines(sound: NonNullable<MediaAnalysis["sound"]>): string[] {
  const lines = [`Sound: loudness ${sound.loudnessDb} dB, peak ${sound.peakDb} dB. The sound runs ${span(sound.startsAt, sound.endsAt)}.`];
  if (sound.quiet.length > 0) {
    const shown = sound.quiet.slice(0, LIST_MAX.quiet).map((q) => span(q.start, q.end));
    lines.push(`Quiet stretches of 0.4 s or more (pauses, dead air; cut inside them, keeping a little breath): ${shown.join(", ")}${sound.quiet.length > shown.length ? `, …and ${sound.quiet.length - shown.length} more` : ""}.`);
  }
  if (sound.loud.length > 0) lines.push(`Loudest moments: ${sound.loud.map((m) => `${s2(m.t)} (${m.db} dB)`).join(", ")}.`);
  const loudness = loudnessLine(sound.perSecond);
  if (loudness) lines.push(loudness);
  return lines;
}

function musicLines(music: NonNullable<MediaAnalysis["music"]>): string[] {
  const steady = music.confidence >= 0.4 ? "a steady beat" : music.confidence >= 0.2 ? "a fairly steady beat" : "a loose beat: check by ear";
  const interval = 60 / music.bpm;
  const lines = [`Music: ${music.bpm} BPM, ${steady} (${music.confidence}). A beat every ${s2(interval)}, a bar (4 beats) every ${s2(interval * 4)}.`];
  const cutShort = music.beats.length >= MUSIC_LIMITS.beats || music.barStarts.length >= MUSIC_LIMITS.bars;
  if (music.beats.length > 0) {
    const last = s2(music.beats[music.beats.length - 1]);
    lines.push(cutShort ? `First beat ${s2(music.beats[0])}. Beats and bars were kept up to ${last} only; past that, keep counting at the same tempo and check by ear.` : `First beat ${s2(music.beats[0])}, last ${last}; ${music.beats.length} beats.`);
  }
  if (music.barStarts.length > 0) {
    const shown = music.barStarts.slice(0, LIST_MAX.bars).map((t) => t.toFixed(2));
    const more = music.barStarts.length > shown.length ? ` …and ${music.barStarts.length - shown.length} more, about every ${s2(interval * 4)}` : "";
    lines.push(`Bars start at (seconds): ${shown.join(" ")}${more}. Beats fall evenly between them.`);
  }
  if (music.parts.length > 0) {
    const loudest = music.parts.reduce((a, b) => (b.energy > a.energy ? b : a));
    lines.push("Parts of the song (by loudness; quiet parts are often a verse or intro, the loudest the chorus or drop):");
    for (const part of music.parts) {
      const jump = part.jump === 0 ? "" : `, ${part.jump > 0 ? "+" : ""}${part.jump} from the part before`;
      lines.push(`  ${span(part.start, part.end)} ${part.level} (energy ${part.energy}${jump})${part === loudest ? " ← the peak" : ""}`);
    }
  }
  if (music.hits.length > 0) lines.push(`Hardest hits (land a cut, a title or an impact here): ${music.hits.map((h) => `${s2(h.t)} (${h.strength})`).join(", ")}.`);
  lines.push("Times are seconds into the song's file. On the timeline, a moment t seconds into the file falls at frame start + round(t × fps) − in, with the song clip's start and in (both in frames, as get_project shows them) at speed 1.");
  return lines;
}

// Everything measured in a file, for fetch. sheetShown: whether the sheet of frames follows as a picture.
export function measuredText(kept: KeptAnalysis | null, now: Date, sheetShown: boolean): string {
  if (!kept) return NOT_MEASURED;
  if (!kept.analysis) return `It couldn't be measured: ${(kept.failure ?? "no reason was kept").replace(/[.\s]+$/, "")}. Go by its name, event and length.`;
  const { picture, sound, music } = kept.analysis;
  const lines = [`What's in it (measured ${timeAgo(kept.measuredAt, now)} by the editor; times are seconds into the file):`];
  if (picture) {
    lines.push(`Picture: ${picture.shots.count === 1 ? "1 shot" : `${picture.shots.count} shots`}, ${picture.shots.perMinute} a minute; the first runs ${s2(picture.shots.firstSeconds)}, the middle length is ${s2(picture.shots.medianSeconds)}.`);
    lines.push(...shotLines(picture));
    lines.push(colorLine(picture.color));
    if (picture.sheet) {
      const at = picture.sheet.times.map((t) => s2(t)).join(", ");
      lines.push(
        sheetShown
          ? `A sheet of ${picture.sheet.times.length} frames follows as a picture, each labelled with its time: ${at}. Read left to right, top to bottom.`
          : `It has a sheet of frames at ${at}, but it couldn't be shown here.`,
      );
    }
  }
  if (sound) lines.push(...soundLines(sound));
  else if (kept.analysis.kind === "video") lines.push("Sound: none was heard (no sound track, or silence).");
  if (music) lines.push(...musicLines(music));
  else if (sound) lines.push("No steady beat was found (speech, ambience, or free-time music).");
  return lines.join("\n");
}
