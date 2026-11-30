# Taste: what makes an edit look professional

Read this when you decide how much to add to an edit, pick a starting style, or check a finished timeline for anything that looks gimmicky before you hand it back.

## The short version

- Restraint is the default. Every effect needs a reason you could say out loud. "It looks cool" isn't one.
- Hard cuts are the spine. Use one transition kind per video, and only at real changes: at most 1 cut in 5 for most styles, almost none for a documentary.
- Pick one signature effect and use it once or twice. Never stack two effects on one clip at the same moment.
- Text lands and then holds still. Exits are shorter than entrances. Use two fonts at most.
- Match the shots to each other first, using each file's measured colour. Then put one look over the whole video at 60 to 85% strength, with skin kept natural.
- Leave text up long enough to read: 0.5 s plus 0.3 s a word. Captions shouldn't run faster than about 20 characters a second.
- Music sits 15 to 20 dB under the voice. Sound effects sit well over the music: 2 to 4 dB over it isn't heard (topic "sound-design"). Aim the finished voice near -14 dB for posting, without pushing past the peak limit.
- Let shots breathe, cut on action, keep the eye where it was, and keep people on their side of the 180° line.
- Before you hand it back, run the checklist at the end of this topic on a fresh `get_project`.

## Why edits look generated

An edit looks cheap when the editing shows more than the video: effects as decoration, every cut treated alike, everything always moving. A professional edit spends effects like money. Most cuts are plain, and the few effects left mean something.

When two goals fight at a cut, rank them: the feeling first, then the story, then the rhythm, then where the eye is, then screen direction and space. A cut that lands on the beat but loses the laugh is the wrong cut.

## Gimmicky vs professional

| The tell | Why it looks amateur | Do this instead |
| --- | --- | --- |
| A transition on every cut | The viewer watches the edit, not the video | Hard cuts. A transition only where time, place or mood changes |
| Three kinds of transition in one video | Reads like a template's demo reel | One kind per video, plus a final fade in long-form |
| A whip or zoom with nothing on screen to cause it | Motion with no reason feels random | Every non-cut join has a cause: a movement, a turn, a beat |
| Titles that keep pulsing, shaking or creeping in scale | Nothing settles, so nothing reads as finished | Text animates in, then holds still |
| Every text a different entrance, exits as slow as entrances | Random, and each line drags | One entrance per role; exits about half as long |
| Three or more fonts | No hierarchy | One display face and one text face |
| A look at full strength, or two looks stacked | Overcooked. Skin goes orange or grey | One look at 60 to 85%, on one layer |
| Shots that don't match | One bluer or darker shot reads as a mistake | Correct the odd one out before any look |
| A punch-in on every cut, or two in a row at one scale | Twitchy. The zoom stops meaning anything | Punch in on the lines that matter; alternate scales |
| A push, a zoom transition and a glitch on one clip | The motions fight and the frame jitters | One effect per clip at any moment |
| Cutting on every beat of the song | Predictable within ten seconds | Let some shots run across a bar |
| Music as loud as the voice, wall to wall | Hard to follow; it covers weak moments | 15 to 20 dB under the voice, sometimes gone |
| A whoosh on every cut | Generic and tiring | A few sounds, each with a cause on screen |
| Flash text gone before it's read | People feel they missed something | 0.5 s plus 0.3 s a word, never under 1.5 s |
| Every shot the same length | Mechanical, like a slideshow | Never the same length three times in a row |
| Ending in the middle of a move | Feels cut off | End on a settled frame held 1 s or more |

## Cuts and transitions

- **Hard cuts carry the video.** A crossfade says "time passed". A dip says "new chapter". A fade opens or closes a long video. Whip, slide and zoom say "energy", so they are the rarest. Kinds and lengths are in the transitions topic (`get_editing_guide` with topic "transitions-and-motion").
- **One kind per video**, the one that fits the style. A long video can add one fade at the very end.
- **Budget it.** Most styles keep transitions to 10 to 20% of the cuts on the main track, a documentary or minimal style to 5% or fewer. If the space's style says "lots", follow it.
- **Accents are rare too.** A punch-in, a text pop or a snap zoom on a cut is an accent. At most 1 cut in 3 or 4 gets one.
- **Let shots breathe.** Hold 0.3 to 0.75 s before a payoff, give the payoff about twice the length of the shots around it, and end on a settled frame of 1 s or more.
- **Vary lengths.** Never three shots in a row of the same length, within 2 frames. The slowest part should run about three times slower than the fastest. Shot lengths per pace are in the pacing topic.

To take a stray transition off, and an accidental fade-through-black between two clips:

```json
[
  {"op":"update_clip","clipId":"c6","patch":{"transitionIn":null}},
  {"op":"update_clip","clipId":"c5","patch":{"transitionOut":null}}
]
```

## One signature effect

A video can have one thing people remember it by: a snap zoom on the drop, a whip into the reveal, a flashback in B&W, a short glitch on a retro title. Pick it before you start, use it once or twice, and tell the person.

- The stylised parts of `adjust` (vhs, glitch, split, pixelate, blur) are signature effects, not decoration: only when the style asks, at a low amount, for a few seconds. A fine grain over the whole video is part of a look, not an effect.
- **No stacking.** One motion per clip at any moment (a push, a punch-in or a transition) and one stylised effect per clip. If a clip has a scale keyframe and a zoom transition, remove one:

```json
{"op":"update_clip","clipId":"c9","patch":{"keyframes":{"scale":[]},"transitionIn":null}}
```

## Text that lands and holds

- **Text stops moving once it lands.** Emphasis on one line in a video at most, at a small amount. No scale keyframes running the whole length of a title.
- **Exits shorter than entrances.** In over 8 to 12 frames at 30 fps, out over 4 to 6, or no exit at all.
- **One entrance per role.** Every title the same way, every label the same way (`get_editing_guide` with topic "on-screen-text").
- **Two fonts at most**: one for display and one for reading, or one family in two weights. Count the font= values in `get_project`, plus the font on the "Captions:" line. Fonts not in the guide's list are drawn in a fallback.
- **One accent colour** for a highlighted word, only when that word carries the meaning.

To calm a title that pulses and exits slowly:

```json
{"op":"update_clip","clipId":"c14","patch":{"emphasis":null,"animationOut":{"preset":"fade","frames":5}}}
```

**Long enough to read.** Text that carries meaning stays up 0.5 s plus 0.3 s a word, and never under 1.5 s:

| Words | Seconds | Frames at 30 fps |
| --- | --- | --- |
| 1 to 3 | 1.5 | 45 |
| 6 | 2.3 | 69 |
| 9 | 3.2 | 96 |
| 12 | 4.1 | 123 |

Captions follow speech, so you can't hold them longer. Divide each caption line's characters by its seconds. Over about 20 a second is hard to follow. The usual cause is a sped-up talking clip, so keep those at speed 1. If someone just talks fast, say so.

## Colour: matched shots, one look

The colour topic has the fields and looks (`get_editing_guide` with topic "color-and-looks"). The taste rules:

**Match first, with measurements.** `fetch` with "asset:<id>" gives each video's average colour: brightness and saturation from 0 to 1, warmth from -1 (blue) to 1 (orange). Pick an anchor, usually the face talking to camera, and compare the other files to it:

| Differs from the anchor by more than | It will look like |
| --- | --- |
| 0.1 brightness | A darker or brighter shot |
| 0.15 warmth | A bluer or more orange shot |
| 0.15 saturation | A washed-out or loud shot |

Nudge the odd one out with small `adjust` numbers, 0.05 to 0.15. A recap's anchor reads brightness 0.52, warmth 0.10. One gym clip reads 0.38 and -0.12, darker and bluer:

```json
{"op":"update_clip","clipId":"c3","patch":{"adjust":{"brightness":0.1,"temperature":0.12}}}
```

The numbers average the whole file, so a long file with a sunset at the end reads warmer than the part you used: check its frame sheet. They're measured on the file as recorded, so grading doesn't change them. Use them to find the odd one out, not to prove a fix worked, and ask the person to look.

**One look per video**, on one adjustment layer at 60 to 85% (amount 0.6 to 0.85), never on the layer and the clips both. B&W and Sepia go on at full strength. To bring a look on layer c30 down to 75%:

```json
{"op":"update_clip","clipId":"c30","patch":{"transform":{"opacity":0.75}}}
```

**Skin wins.** With faces on screen, keep total saturation at +0.3 or less and temperature between -0.15 and +0.35. If skin fights the look, the look loses. Soft shadows read as polish. Crushed blacks and blown-out whites read as broken.

## Sound you can check

You can't listen, but you can do the arithmetic.

**Volume in dB.** A clip's volume v changes its level by 20 × log10(v) dB. A track's volume multiplies on top, and so do ducking keyframes.

| volume | 2 | 1 | 0.5 | 0.25 | 0.18 | 0.1 | 0.05 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| dB | +6 | 0 | -6 | -12 | -15 | -20 | -26 |

**Each file's loudness.** `fetch` gives "Sound: loudness … dB, peak … dB" for every file with sound, measured close to the loudness figure platforms use, though not identical. A clip's level in the mix is about its file's loudness plus the dB of its volume.

**Music 15 to 20 dB under the voice.** The usual starting volumes (0.15 to 0.25) assume song and voice files are about as loud. Songs are usually mastered far louder than phone speech, so check. A voice file at -22 dB at volume 1 sits at -22. A song file at -10 at volume 0.2 sits at -24, only 2 dB under. For 18 dB under it needs -40: 30 dB down, volume 0.03. Duck it there while people talk (the music-and-sound topic), and let it come back up 6 to 10 dB in quiet stretches of 1.5 s or more.

**Sound effects well over the music** at that moment, still under the voice, few, and each with a cause on screen. In one trailer, effects 2 to 4 dB over the music went unheard and the hits that were heard rose 9 to 13 dB; topic "sound-design" has the levels and how to duck the music under a hit.

**Loud enough to post.** YouTube and most apps turn videos louder than about -14 down to it, and leave quieter ones quiet. EasyEdit's export doesn't set loudness; it only stops peaks past -1 dB. Level volume puts each voice near -20, about 6 dB quieter than most videos. To bring it up:

- The voice sits at its file's loudness plus the dB of its clip and track volume. Aim for about -16 to -14 for YouTube or the apps.
- The file's peak plus the same dB must stay under -1. Past that, the mix limiter flattens the loudest words.
- Compress the voice first (its `sound` field; the editor's Clean up voice sets compress 0.5), then raise the voice track's volume, about 1.6 for +4 dB, up to the peak limit. A clean -16 beats a squashed -14.
- You can't measure the finished mix. Say what you set, and ask the person to play it with the audio meter open (Shift+M).

## Shots and continuity

- **Cut on action.** End a shot partway through a movement and pick it up in the next. Loudest moments (a clap, a kick, a door) mark the action, and the frame sheet shows the movement around it.
- **Eye-trace.** Note where the subject sits in each frame sheet (left third, middle or right third) and put the next shot's subject near the same spot. On a punched-in clip, nudge x to help.
- **The 180° line.** When two people talk, one stays on the left looking right and the other on the right looking left, in every shot. Skip a shot from the far side, where they swap, or put a straight-on or wide shot between. Things moving across the frame keep one direction across a run of shots, changing only at a chapter or with a turn on screen. `flipH` mirrors any writing in the shot too, so it's a last resort.
- **Change size or angle.** Two shots of one subject at the same size from nearly the same angle read as a jump. Punch in, or pick another angle.

## Starting styles

People may pick a starting style or describe one. Each is a bundle of choices across every layer. The space's saved style still comes first (`get_editing_guide` with topic "your-style"). Numbers are at 30 fps.

| Style | Pace (shot length) | Transitions | Type | Look | Sound | Text motion |
| --- | --- | --- | --- | --- | --- | --- |
| Clean documentary | 4 to 8 s; interviews up to 10 to 15 s with b-roll of 6 s or less | Cuts, J and L cuts; one crossfade for time passing at most | One serif or sans in two weights (Source Serif 4 or Inter); small lower thirds, left aligned | Matched, natural; no look, or Warm at 0.5 | Music 20 dB or more under the voice, room sound kept, no effect sounds | fade in 12 to 20 frames, no emphasis |
| High-energy hype | 0.5 to 1.5 s, short bursts, a held beat before the drop | Cuts on beats; one accent kind (whip or zoom) on at most 1 cut in 3 or 4; one snap zoom on the drop | One bold condensed face in caps (Anton, Bebas Neue or Oswald) | Vivid or Drama at 0.7 to 0.8, skin capped | A strong beat; 1 or 2 beats of near-silence before the drop; few effect sounds | scale_punch or pop 6 to 8 frames, then still; out 4 frames |
| Cinematic | 3 to 6 s, long holds on key moments | Cuts, motivated match cuts, slow crossfades of 20 to 30 frames; a dip to black between chapters | A classic serif (Playfair Display or DM Serif Display), small, centred, letter-spaced; titles on black | Dusk or Moody at 0.6 to 0.8, fine grain | An ambient bed that builds; silence used on purpose | fade 24 to 45 frames, no bounce |
| Minimal | 3 to 5 s | Cuts; one crossfade or slide kind | One geometric sans in two weights (Inter, DM Sans or Space Grotesk); lots of empty space | Clean, slightly bright, the brand colour as the one accent | A light bed 18 to 20 dB under the voice; sounds only for real clicks | fade or slide_up 6 to 12 frames, one element at a time |
| Retro | 2 to 4 s, a handheld feel | Cuts; a short glitch only at section breaks, once every 20 to 30 s at most | A monospace date stamp (JetBrains Mono) and one bold sans | Vintage or Fade at about 0.7; vhs at 0.2 to 0.4 on the layer | Synth or lo-fi music | typewriter, or none |
| Lo-fi vlog | 2 to 5 s, jump cuts every 3 to 8 s | Cuts and jump cuts; punch-ins at 1.1 to 1.2 | A friendly sans (Nunito or Poppins), with one handwritten accent (Caveat) at most | Warm or Fade at 0.6 or less | A lo-fi bed 18 to 24 dB under the voice; room sound kept | pop 8 to 10 frames, or typewriter |
| Editorial | 3 to 5 s | Cuts; slides as the one kind; picture-in-picture for side by side | A display serif with a clean sans (Playfair Display with Inter); big hero words, small labels, lined up on guides | Clean, slightly muted (saturation -0.1), one strong accent colour | Modern, minimal music; a few precise sounds | slide_up 15 to 21 frames, lines 3 frames apart |
| Kinetic type | Scenes of 3 to 7 words, 1.5 to 3 s; words change on beats, layouts on bars | Cuts on beats; no footage transitions | One bold family in two or three weights (Montserrat or Archivo Black) | Flat backgrounds in 2 or 3 colours | A voice or a strong beat; words land on beats and syllables | Each word its own clip, 2 to 4 frames after the last; one move per word, then hold |

- Say in one line which style you're starting from, so it's easy to change.
- For a style that should stick, offer to save its pace, transitions, transitionKinds and look with `save_style`, after the person agrees.
- Beats and bars for the hype, retro and kinetic styles come from `fetch` on the song: its BPM, bar starts and hardest hits.

## Common mistakes

- Adding effects because they exist.
- A different signature effect in every section, so none is a signature.
- A third font slipped in by the caption style or a single label.
- A look on both the adjustment layer and the clips, so it comes out twice as strong.
- Trusting a 0.2 music volume without checking the song's loudness against the voice's.
- Raising the voice past the peak limit, so the limiter squashes it.
- Using measured colour to claim a grade worked. It measures the file, not the graded clip.
- Picking a shot from across the 180° line because its frame looked nice.

## The checklist

Run this on a fresh `get_project`, every page, before you hand the video back. Fix what fails in small batches (references/final-check.md), and tell the person what you took out and why.

1. **Transitions.** Count in= and out= transitions on the main track (not the in= seconds after asset=, which is where the footage starts). At most 20% of cuts, 5% for documentary or minimal, unless the style says "lots". One kind, plus an end fade.
2. **First frame.** The first clip has no transition in, and the first text no fade, pop, slide or typewriter.
3. **Signature.** One effect, used at most twice. Stylised adjust fields other than grain appear on two clips at most.
4. **No stacking.** No clip has a transition and a kf.scale, kf.x or kf.y in the same frames, or two stylised effects.
5. **Punch-ins.** No scale over 1.25 on a 1080-wide file. No two pieces of one take in a row at the same scale. At most 1 cut in 3 or 4 has an accent.
6. **Text motion.** emphasis= on one text clip at most. No text keyframes running its whole length. Each anim-out shorter than its anim-in. One entrance per role.
7. **Fonts.** Distinct font= values, plus the Captions font: two at most, all from the guide's list.
8. **Reading time.** Each text clip lasts at least 0.5 s plus 0.3 s a word, and 1.5 s.
9. **Captions.** No caption line over about 20 characters a second. Talking clips at speed=1.
10. **Look.** One look, on one layer at amount 0.6 to 0.85 (1 for B&W or Sepia), or on the clips, not both. Total saturation +0.3 or less where faces show.
11. **Matching.** Every file's measured colour within 0.1 brightness and 0.15 warmth and saturation of the anchor, or corrected with adjust.
12. **Shot lengths.** No three shots in a row within 2 frames of each other. The payoff is among the longest. The last shot holds 1 s or more.
13. **Sound.** Music 15 to 20 dB under the voice while people talk. Effects well over the music (2 to 4 dB over it isn't heard). Voice near -16 to -14 for posting, with peak plus gain under -1.
14. **Continuity.** In the frame sheets of shots you used, people stay on their side and moving things keep their direction.
15. **Change.** In a Short, nothing holds over about 6 s without a change. No b-roll run over 6 s.
