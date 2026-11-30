# Talking videos, vlogs and tutorials

Read this when you cut someone talking to camera, a vlog or a tutorial: pauses, filler and retakes, punch-ins, keeping the picture changing, and showing steps on screen.

## The short version

- Look inside the footage before you cut. `fetch` with "asset:<id>" gives each talking file's quiet stretches, loudest moments and a sheet of its frames. `get_project` gives the caption lines with their times.
- Cut in silences. A silence of 400 ms or more is a safe cut. 150 to 400 ms needs someone to check it by ear first. Under 150 ms, never cut. Leave 30 to 200 ms of air on each side of a cut.
- Cut false starts, retakes and filler. Keep laughs and reactions whole, keep words someone repeats for emphasis, and leave a beat after a key point.
- Punch in to about 1.1 to 1.25 on a line that matters, never on a timer. Two cuts in a row at the same scale read as a twitch.
- Keep the picture changing. In a Short, change something every 4 to 6 s. In a long YouTube video, cut every 5 to 15 s and add a bigger visual beat every 20 to 45 s.
- B-roll runs at most 6 s at a stretch. Then come back to the face.
- Use J and L cuts where the speaker or the scene changes, about 0.2 to 0.5 s long.
- In a tutorial, show the result first, give each step one card, hold the screen 7 to 10 s while it works, and zoom on the detail being named.

Numbers in frames assume 30 fps. Read the fps from the Format line of `get_project` and multiply: 0.4 s is 12 frames at 30 fps, 10 at 24 and 24 at 60.

## Read the footage first

You can't play the footage, but the editor has measured most of it. Call `fetch` with "asset:<id>" for each talking file. A 43-second piece to camera reads like this (shortened):

```text
What's in it (measured 2 hours ago by the editor; times are seconds into the file):
Picture: 1 shot, 1.4 a minute; the first runs 42.60s, the middle length is 42.60s.
  1. 0.00–42.60s (42.60s)
Colour on average: mid-bright, moderately saturated, warm (brightness 0.48, saturation 0.31, warmth 0.18).
A sheet of 12 frames follows as a picture, each labelled with its time: 1.80s, 5.30s, … 40.20s.
Sound: loudness -24.1 dB, peak -4.2 dB. The sound runs 0.75–41.90s.
Quiet stretches (pauses, dead air): 12.40–14.20s, 27.75–29.50s.
Loudest moments: 18.25s (-11.3 dB), 33.50s (-12.0 dB).
Loudness each second, in dB: -60 -31 -24 -23 -25 …
```

What each part tells you:

| Measurement | Where | What it finds | What it misses |
| --- | --- | --- | --- |
| "The sound runs" | `fetch` | Dead air before the first word and after the last | Nothing in the middle |
| Quiet stretches | `fetch` | Pauses of 1.5 s or more: thinking, looking at notes, a long breath | Every shorter pause |
| Caption lines | `get_project` | Gaps between lines show pauses over 0.6 s. The text shows false starts, retakes and filler | Times of single words |
| Loudest moments | `fetch` | A laugh, a clap, a raised voice, something dropped | Quiet moments that matter |
| Loudness each second | `fetch` | Where talking stops and starts, one number a second | Anything shorter than a second |
| Shots and frame sheet | `fetch` | One long take or many. How tight the framing is, where the face sits, which way the person looks | What happens between the frames shown |

Times in `fetch` are seconds into the file, not the timeline. To turn a file time t into a timeline frame for one clip, take the clip's start frame, its in= (seconds) and its speed= from `get_project`:

frame = start + round((t − in) × fps ÷ speed)

A talking clip c4 starts at frame 600 with in=10.00s and speed=1, at 30 fps. File time 12.40 s is frame 600 + 2.4 × 30 = 672. If the time is before the clip's in, or past where it ends, that moment isn't in the clip.

If `fetch` says "Not measured yet", the editor hasn't seen the file. Ask the person to open any project of that space in the editor for a minute, then fetch again. Until then, go by caption lines, names and lengths.

## Cut in the silences

A cut in speech is safe only where nobody is making a sound. How long the silence is decides it:

| Silence | Frames at 30 fps | What to do | Can you find it? |
| --- | --- | --- | --- |
| 400 ms or more | 12 or more | A clean cut. Take it out if the pace wants it | Over 1.5 s from quiet stretches, over 0.6 s from caption gaps. 0.4 to 0.6 s only with the editor's Cut pauses |
| 150 to 400 ms | 5 to 12 | Often a breath inside a sentence. Cut only after someone listens | No. Leave these alone |
| Under 150 ms | under 5 | Never. The cut lands inside a word | No |

How much to take out depends on the pace: quick cuts every pause of 0.6 s or more, calm leaves most of them. The pacing topic has the detail (`get_editing_guide` with topic "pacing"). For many pauses at once, the editor's Cut pauses in the Captions tab is quicker and exact. Suggest it.

Leave air on both sides:

- Keep 30 to 200 ms of the silence on each side of the cut: 1 to 6 frames at 30 fps. Tight (1 to 2 frames) feels energetic. Loose (4 to 6) feels calm, for a documentary or a study channel.
- Quiet stretches are measured in quarter-second steps, and a soft last word or a breath can sit just inside one. Keep at least 3 frames on the speech side of each edge.
- Between two speakers, leave 400 to 600 ms of air (12 to 18 frames), so the answer doesn't trample the question.
- Give each cut a 1-frame sound fade on both sides (`fadeOut` on the piece before, `fadeIn` on the piece after). It stops the click.

Here is the 1.8 s pause from the example above, in clip c1 (start 0, in=0.00s, speed=1). Speech stops at 12.40 s, frame 372, and starts again at 14.20 s, frame 426. Keep 4 frames after the last word and 3 before the next, so frames 376 to 423 go. Split at the later frame first, so c1 keeps its start:

```json
[
  {"op":"split_clip","clipId":"c1","at":423},
  {"op":"split_clip","clipId":"c1","at":376}
]
```

The result names the new pieces. Say c8 runs from 423 and c9 is the pause, 376 to 423. Remove the pause with ripple and fade both sides:

```json
[
  {"op":"remove_clip","clipId":"c9","ripple":true},
  {"op":"update_clip","clipId":"c1","patch":{"fadeOut":1}},
  {"op":"update_clip","clipId":"c8","patch":{"fadeIn":1}}
]
```

A ripple only closes the gap on its own track. Move the text and b-roll after the cut left by the frames removed, and make the same cut on a linked audio clip in the same calls. The pacing topic shows both.

## Filler, false starts and retakes

Caption lines give each line's times and words, not each word's time. So you can cut whole lines, but not a single "um".

- **Single filler words** ("um", "uh", "like", "you know"): ask the person to use Cut filler words in the Captions tab, with Lines set to Cut video. It cuts each word at its own time.
- **A false start**: a line that stops partway and starts again ("So the first— so the first thing is"). Cut the broken line: split at the gap before it and the gap after it, and remove it.
- **A retake**: two lines that say nearly the same thing. People usually restart because the first take went wrong, so keep the last one. If the first is clearly cleaner, or you can't tell, ask.
- **Dead air at the ends**: start the clip 2 or 3 frames before the first word and end it 4 to 6 frames after the last. "The sound runs" gives both.

What to keep:

- **Repeats said for emphasis.** "It's really, really cheap" and "Every. Single. Time." are on purpose. Cutting them flattens the delivery. Only cut a repeat that is a stumble.
- **Laughs and reactions, whole.** A loudest moment just after a funny line is often the laugh. Let the clip run past the line until the laugh ends.
- **A beat after a key point.** In a steady or calm video, leave 0.5 to 1 s after the main claim so it lands.
- **A held pause before a reveal.** 0.3 to 0.75 s of quiet before the payoff builds it.

Never move a speech cut to land on a music beat. Put the b-roll changes and text on the beats instead (`get_editing_guide` with topic "music-and-sound").

## Punch-ins

A punch-in crops into the same shot to make a new framing. It hides a jump cut and marks the line that matters. The mechanics are in the transitions topic (`get_editing_guide` with topic "transitions-and-motion"). The taste of it:

- **Scale 1.1 to 1.25.** Check the file's size in `list_assets`. A 1080-wide file in a 1080-wide frame goes soft past about 1.25. A 4K file has room to spare.
- **Motivated, not on a timer.** Punch in on the claim, a number, the turn in the story, the last word of the funny line. Come back to 1 at the next sentence.
- **Never two cuts in a row at the same scale.** A jump cut from 1.15 to 1.15 reads as a twitch. Alternate: 1, 1.15, 1, 1.22. A change of scale reads as a new shot.
- **No more than two cuts in a row in the same framing.** After two jump cuts at scale 1, the third piece gets a punch-in or b-roll.
- **Keep the eyes where they were.** Find the face in the frame sheet. To keep a face at height f on screen at scale s, set y = f + (0.5 − f) × s.

After cutting pauses, a study channel's take is in pieces c1, c8, c10 and c12. The face sits at about y 0.38 in the frame sheet. c8 starts on "this is the part nobody tells you", and c12 on the key number. At 1.15, y is 0.38 + 0.12 × 1.15, about 0.52. At 1.22 it's about 0.53:

```json
[
  {"op":"update_clip","clipId":"c8","patch":{"transform":{"scale":1.15,"y":0.52}}},
  {"op":"update_clip","clipId":"c12","patch":{"transform":{"scale":1.22,"y":0.53}}}
]
```

c10 stays at scale 1. A piece you split off a punched-in clip later copies its scale, so set it back if it shouldn't have it.

## Keep the picture changing

People scroll when the picture holds still too long. A change can be a cut, a punch-in, a b-roll shot, a text card or a new place.

| Video | A change every | A bigger beat |
| --- | --- | --- |
| Short or Reel (9:16) | 4 to 6 s after the opening, no single framing over about 7 s | The hook, each point, the ending |
| Long YouTube (16:9) | 5 to 15 s: a jump cut or punch-in | At least every 20 to 30 s in the first minutes, every 30 to 45 s in the body: b-roll, a card, a graphic, a new location |

- Spend the bigger beats where a new topic starts, not on a timer. One card that stays up for a whole topic beats many quick flashes.
- To check, list the main track's pieces and the overlay clips from `get_project` with their times. Find any stretch longer than the limit with nothing new.
- **B-roll runs at most 6 s at a stretch.** Cut it in and out on sentences, never over the funny line or the main claim, and keep the face for the hook, the main point and the ending. The b-roll topic covers placing it (`get_editing_guide` with topic "b-roll").
- **Overlays stay off the face.** Check where the face is in the frame sheet. Lower thirds stay low. Start a card 0.2 to 0.6 s before the words it belongs to, and keep it until that topic ends.

## J and L cuts

Letting the sound lead or trail the picture is the cheapest way to make a talking edit feel finished.

- **L cut at a speaker change:** the picture cuts to the listener while the speaker finishes, so we see the reaction.
- **J cut into a new scene:** the street noise or the next speaker comes in before the picture.
- **Out of b-roll:** let the face's sound lead the face back by a few frames.

Use about 0.2 to 0.5 s at a speaker change (6 to 15 frames at 30 fps), and up to 1 to 2 s leading into a new scene. Separate the sound first. The pacing topic shows the ops.

## Vlogs

A vlog follows the day, but it still opens on the best moment (`get_editing_guide` with topic "story-shapes").

- **Pick moments from the shots list.** A long phone clip often holds several shots. Take one with add_media's `in_seconds` and `duration_seconds`, from its start and end in `fetch`. Skip the first and last half second of a phone shot, where the camera settles.
- **Jump cuts are part of the look.** Vary them with punch-ins at 1.1 to 1.2, so they read as rhythm and not as mistakes.
- **Keep the place's sound.** Room tone, traffic and wind make a vlog feel real. Set b-roll's own sound to 0.1 to 0.25 rather than muting it.
- **Mark each new place.** Hold an establishing shot of 2 to 3 s when the location changes. It's a natural visual beat.
- **Let a walk-and-talk run** while the person is saying something worth hearing, up to the change limit above.
- Music sits well under the voice. The taste topic has the numbers (references/taste.md).

## Tutorials and screen recordings

**Show the result first.** Open on the finished dish, the working app or the fixed bike for 2 to 3 s, then go back to the start. The how-to shape in the story-shapes topic gives the timings.

**One card per step.** A numbered card ("1. Brown the gnocchi") tells people where they are. Put it up 0.2 to 0.6 s before the voice names the step, keep it until the step ends, and never for less than 3 s. Use the same preset, place and entrance for every card. Find the step's start from the caption lines, then call `add_text`:

```text
{"items":[{"text":"1. Brown the gnocchi","preset":"subtitle","start_seconds":4.6,"duration_seconds":6.5},
          {"text":"2. Add the sauce","preset":"subtitle","start_seconds":11.2,"duration_seconds":7.0}]}
```

Then give each card the same quiet entrance, and an exit about half as long:

```json
[
  {"op":"update_clip","clipId":"c20","patch":{"animationIn":{"preset":"slide_up","frames":9},"animationOut":{"preset":"fade","frames":5}}},
  {"op":"update_clip","clipId":"c21","patch":{"animationIn":{"preset":"slide_up","frames":9},"animationOut":{"preset":"fade","frames":5}}}
]
```

**Screen recordings.**

- Hold one framing for 7 to 10 s while the screen does its work. No transitions between steps.
- Zoom on the thing the voice names, as it names it. Move in over 12 to 18 frames with "ease_in_out", hold while it matters, and move back out the same way.
- Scale 1.3 to 1.8 on a screen recording. Past about 2, small text goes soft.
- To bring a detail at frame position p toward the middle at scale s, set x = p + (0.5 − p) × s, and the same for y. Keep each within 0.5 ± (s − 1) ÷ 2, or the edge of the frame shows.
- An explanation card or diagram stays up 5 to 7 s if simple and 8 to 14 s if complex, never under 3 s.
- To point at something, draw one arrow or box (the guide's Shapes section) when it's named, and remove it when the step ends.

A 16:9 screen recording c3 runs 300 frames. At frame 90 of the clip the voice says "now hit Export", and the frame sheet shows the button at x 0.82, y 0.12. At scale 1.6, x is 0.82 − 0.32 × 1.6, about 0.31, and y is 0.12 + 0.38 × 1.6, about 0.73. Both are inside 0.2 to 0.8. The zoom starts 9 frames before the word and goes back out at frame 210:

```json
{"op":"update_clip","clipId":"c3","patch":{"keyframes":{"scale":[{"at":81,"value":1,"ease":"ease_in_out"},{"at":99,"value":1.6},{"at":210,"value":1.6,"ease":"ease_in_out"},{"at":228,"value":1}],"x":[{"at":81,"value":0.5,"ease":"ease_in_out"},{"at":99,"value":0.31},{"at":210,"value":0.31,"ease":"ease_in_out"},{"at":228,"value":0.5}],"y":[{"at":81,"value":0.5,"ease":"ease_in_out"},{"at":99,"value":0.73},{"at":210,"value":0.73,"ease":"ease_in_out"},{"at":228,"value":0.5}]}}}
```

A host's face in a corner over the recording is picture-in-picture, in the b-roll topic.

## Common mistakes

- Cutting from caption lines alone and missing the long pauses that `fetch` lists as quiet stretches, or the reverse.
- Cutting a silence of under 150 ms, which clips the end of one word or the start of the next.
- Using file times from `fetch` as timeline times. Convert with the clip's start, in and speed first.
- Taking out every repeat, including the ones said for emphasis.
- Cutting the laugh after the funny line, or trimming the line so tight the reaction never comes.
- Two jump cuts in a row at the same punch-in scale, or a punch-in on every cut.
- A punch-in that moves the face toward the top edge, because y wasn't moved with the scale.
- B-roll that covers the speaker for 10 s, or covers the main claim.
- A ripple cut on the talking clip with text, b-roll and linked audio left where they were.
- Step cards that change style or position from step to step, or vanish before the step ends.
- Zooming a screen recording so far that its text goes soft, or so far to one side that the frame's edge shows.

## Before you hand it back

Run the full pass in references/final-check.md. For a talking video, also check:

- Every pause you cut was 400 ms or more, with air on both sides, and the same cut is on any linked audio clip.
- No two pieces of one take in a row at the same scale, and no punch-in past 1.25 on a 1080-wide file.
- No stretch longer than the table above allows without a change, and no b-roll run over 6 s.
- Captions are on for every talking clip and still line up after the cuts.
- Run the checklist at the end of references/taste.md.
- Tell the person which cuts you placed from measurements alone, and ask them to listen to those once.
