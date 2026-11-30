# Montages and edits

Read this when you build a montage or an edit from many clips set to music: a fan edit, a sports, travel or event montage, a recap reel or a velocity edit.

## The short version

- Build to one peak. Opening about 8 to 12% of the length, a slow hero moment 12 to 15%, the main climb 55 to 65%, the close 13 to 16%. End on a settled frame held at least 0.8 s.
- Fetch the song and every clip first. The payoff goes on the part marked "← the peak" and on its hardest hit. Pick shots by their number and times.
- Alternate energy. Never put two high-energy shots back to back, and never use the same shot length three times running.
- Hold 0.3 to 0.75 s longer just before the payoff, and play the payoff at normal speed.
- Join shots by movement and framing. Use the frame sheets to keep direction and screen position flowing across cuts.
- Hard cuts are the spine. One accent family for the whole video, on at most one cut in three or four. A flash frame only on the peak.
- Sound effects are few and exact: one riser into one impact per video. About 8 in 18 s sounds designed; about 20 sounds generic.
- Ops take whole frames at the project's fps, from `get_project`. A beat at t seconds in the song is frame round((song start + t − its in_seconds) × fps).

## Build to one peak

A montage works when it climbs to one moment and then lets go. Plan the sections before you pick a shot.

| Section | Share | In 30 s | What happens |
|---|---|---|---|
| Opening | 8–12% | 2.4–3.6 s | Low energy. Set the place or the subject. A title holds at least 1 s after it lands. |
| Hero moment | 12–15% | 3.6–4.5 s | The slowest part. One full action from start to finish, 3 s or more, in one shot. |
| Climb | 55–65% | 16.5–19.5 s | High and low shots in turn, getting tighter. The payoff lands near its end. |
| Close | 13–16% | 3.9–4.8 s | After the peak: a wide, settled frame, held at least 0.8 s. Never end mid-zoom. |

- The payoff (the goal, the summit, the first dance) sits about 70 to 85% of the way in, on the song's peak part and its hardest hit.
- First drafts are always too fast. Decide where the stillness goes first, then fill the rest.
- A common variant for recaps: a fast teaser open, a slower middle, a fast recap at the end.
- Change sections on bar lines. Fetch the song and use its listed bar times (see the "music-video" topic for reading the parts and the beat).

## Pick the shots

Fetch each clip with `fetch` "asset:<id>". A video gives its shots with start and end times, its average colour, its loudest moments and a sheet of up to 12 frames, each labelled with its time.

- Make a short list before you cut: shot number, time, high or low energy, which way things move, and how close the framing is. The sheet shows framing and direction. Loud moments in the clip's sound usually mark the action: a kick, a cheer, a board landing.
- From a 10 s clip, keep the best 3 to 4 s. Never use a raw clip whole.
- Start a piece at least 0.2 s after its shot starts and end it 0.2 s before the shot ends, so no stray frame of the next shot flashes in. On a one-shot phone clip, skip the first and last 0.5 s.
- Shot lengths: 0.5 to 2 s on the beat when you have lots of clips and no single strong one. 1.8 to 3 s for ordinary shots with movement inside. 3 to 8 s for emotional ones. Short bursts of 0.13 to 0.8 s only in a run of a bar or two.
- Make the slowest section about three times slower than the fastest.
- Go by what you've seen. The sheet shows only some moments; ask about a shot you haven't seen before you build on it.

## Keep the energy moving

- Never two high-energy shots back to back. Put a breathing shot (a face, a crowd, a wide) after every one or two big ones. The contrast is what makes the big ones hit.
- Never the same length three times running. 4, 2, 3 beats reads as rhythm. 2, 2, 2 reads as a metronome.
- Cut on the beat for most cuts, not all. About two thirds on a beat is a good target; let the rest follow movement inside the shots.
- Just before the payoff, hold the shot 0.3 to 0.75 s longer than the rhythm so far. The ball in the air, the step before the jump. Then cut to the payoff, at speed 1.

## Match cuts and motion

Cuts disappear when the eye doesn't have to search. Use the sheets to line shots up.

- **Direction.** Keep movement going the same way across a run: if the team attacks left to right in one shot, keep it left to right in the next. Change direction only at a section change, or when the change means something.
- **Position.** Put the next shot's subject where the eye already is. A runner on the right third cuts to a face on the right third.
- **Shape and colour.** A graphic match joins two shots by a shared shape or colour: a basketball hoop to the sun, a spinning wheel to a turning record. One or two in a video are plenty.
- **Action.** Cut in the middle of a movement and let the next shot carry it on.
- **Size.** Step between wide, medium and close. Two frames on the sheets with the same size, place and colour, back to back, read as a jump cut.
- **Zooms.** No more than about 6 zooms or pushes a minute, about 3 s apart at least. The "transitions-and-motion" topic has the scale numbers.

## Accents and flash frames

- Hard cuts are the default. Pick one accent family for the video, say a whip pair or a dip, and use it on at most one cut in three or four, on downbeats or section changes. Every other cut stays clean.
- Don't fade a clip in where it hard-cuts in. It looks like a mistake.
- A flash frame is a dip pair of 2 frames on each side: `transitionOut` on the outgoing clip and `transitionIn` on the incoming one, kind "dip". Use one only on the peak or a big impact, at most once per section, and never two within 4 bars. A black dip is calmer than white.
- Count flashes. No more than 3 in any one second, aiming for one or fewer. See the "accessibility" topic.

```json
[
  {"op":"update_clip","clipId":"c11","patch":{"transitionOut":{"kind":"dip","frames":2,"color":"#ffffff"}}},
  {"op":"update_clip","clipId":"c12","patch":{"transitionIn":{"kind":"dip","frames":2,"color":"#ffffff"}}}
]
```

## Sound effects

Take them from the built-in kit first: audio clips whose assetId is an sfx: id, with no file. Topic "sound-design" lists each whoosh, riser and impact with its length and its hit. For what the kit doesn't have, `search_stock` kind "sound" and add one with `add_media` and its stock_id, at most 3 stock items a call.

- Every effect needs a visible cause: a whoosh on a whip or a fast pan, an impact on the payoff. About 8 in 18 s sounds designed. About 20 sounds like a template.
- One riser into one impact per video, on the payoff. Not at every section.
- A riser ends on the hit: start it at the hit time minus its length. An impact starts on the hit frame, so its peak lands about a frame after the picture, which feels right. Sound slightly late beats sound early.
- When the effect is in the library and measured, `fetch` shows its loudest moment. Start it at the event time minus that moment.
- Use 2 or 3 different whooshes if you need several, never the same one each time.
- When the song's own drums are busy, use fewer effects.
- An effect must stand well clear of the music to be heard: in one trailer, whooshes 2 to 4 dB above the music went unheard, and the hits that were heard rose 9 to 13 dB. Start a hit at volume 1, duck the song to about half under it (topic "sound-design" has the levels), and ask the person to listen.
- The footage's own sound is often the best effect. A crowd roar or a splash at the payoff, brought up for 2 to 4 s, beats any stock boom.

## Kinds of montage

| Kind | Length | Shots | Watch for |
|---|---|---|---|
| Fan edit | 15–30 s | 0.5–2 s, a burst on the drop | One subject. Their best moment on the peak. Only footage they may use. |
| Sports | 30–60 s | 1–3 s, payoff held 2–3 s | The hero shot shows a whole play. Keep the direction of attack the same. |
| Travel | 30–60 s | 2–4 s, hero shots 3–5 s | Match cuts on shape and motion. Gentle. Natural sound in the gaps. |
| Event recap | 45–90 s | 1.5–3 s | Order by time. Faces. One moment of real sound. |
| Velocity edit | 10–20 s | Speed steps on the hits | One speed step per section, on the best moves. |

## Recap reels for events

A recap is the day in order, cut to music, with people in it.

1. **Atmosphere.** A wide of the place and one sound of it, with the event name and date on screen in the first 2 s.
2. **Arrival and setup.** People coming in, things being made ready. Quick.
3. **The day, in order.** Group shots by time or place: morning, afternoon, night, or room by room. Change group on a part change in the song.
4. **People.** Faces, laughs, hugs. These are what people share. Never a roll-call of everyone.
5. **The peak.** The speech, the final, the first dance, on the song's peak part. Let one line of real sound play: duck the music under it (the "music-and-sound" topic has ducking).
6. **The close.** People leaving, the crowd from above, then a held card with the event, date or logo for 2 to 3 s.

Keep text short and in the safe area, and give it time to read (the "on-screen-text" topic).

## Velocity edits

A velocity edit speeds a move up into a hit and slows it on the best part. There are no speed keyframes, so build the step from pieces of one shot, each with its own speed. `update_clip` with speed keeps a clip's length and shows duration × speed of footage from its in point.

A skater's clip at 30 fps, one shot. `fetch` puts its loudest moment at 3.42 s: the board landing. The song's bar at 12.00 s on the timeline should get the landing. Plan:

| Piece | Timeline | Footage | Speed |
|---|---|---|---|
| Run-up | 10.0–11.0 s | 0.9–2.9 s | 2 |
| The flip | 11.0–12.0 s | 2.9–3.4 s | 0.5 |
| Landing | 12.0–13.0 s | 3.4–4.4 s | 1 |

```
{"project_id":"p2","expected_version":7,"items":[
  {"asset_id":"skate1","track_id":"v1","start_seconds":10,"in_seconds":0.9,"duration_seconds":1},
  {"asset_id":"skate1","track_id":"v1","start_seconds":11,"in_seconds":2.9,"duration_seconds":1},
  {"asset_id":"skate1","track_id":"v1","start_seconds":12,"in_seconds":3.4,"duration_seconds":1}
]}
```

Then, with the ids from the result:

```json
[
  {"op":"update_clip","clipId":"c4","patch":{"speed":2,"volume":0}},
  {"op":"update_clip","clipId":"c5","patch":{"speed":0.5,"volume":0}},
  {"op":"update_clip","clipId":"c6","patch":{"volume":0}}
]
```

Slow motion at 0.5 is smooth only on footage filmed in slow motion, so ask first. Sped-up sound is noise, so it's off. One step like this per section is plenty.

## Worked example: a 31-second season recap

The Northfield Comets basketball club wants a vertical recap. `get_project` says 30 fps. `list_assets` shows "comets-anthem" (2:10, 128 BPM) and a dozen game clips. Fetch the song. Shortened:

```
Music: 128 BPM, a steady beat (0.66). A beat every 0.47s, a bar (4 beats) every 1.88s.
Bars start at (seconds): 0.31 2.19 4.06 … 20.94 22.81 24.69 26.56 … 45.31 47.19 49.06 50.94 52.81 …
Parts of the song (by loudness; quiet parts are often a verse or intro, the loudest the chorus or drop):
  0.31–15.31s quiet (energy 0.24)
  15.31–30.31s medium (energy 0.55, +0.31 from the part before)
  30.31–45.31s medium (energy 0.68, +0.13 from the part before)
  45.31–52.81s loud (energy 0.96, +0.28 from the part before) ← the peak
  52.81–60.31s quiet (energy 0.3, -0.66 from the part before)
Hardest hits (land a cut, a title or an impact here): 30.31s (0.74), 45.31s (1), 49.06s (0.81).
```

Start the song at the bar at 22.81 s, so the peak's hit (45.31 s) lands 22.5 s in, 73% of the way. Timeline seconds = file time − 22.81. A beat is 30 × 60 ÷ 128 = 14.0625 frames, so beat b is frame round(b × 14.0625). Work out each one; never keep adding 14.

| Section | Timeline | Frames | Beats | What |
|---|---|---|---|---|
| Opening | 0–3.75 s | 0–113 | 0–8 | Gym lights coming on; the title "COMETS 2025–26" |
| Hero | 3.75–7.5 s | 113–225 | 8–16 | The captain's drive end to end, one shot |
| Climb | 7.5–26.25 s | 225–788 | 16–56 | High and low in turn: 6, 3, 5, 2, 4, 3, 2, 3 beats, then the rise held 4, the payoff 5, then 2 and 1 |
| Payoff | 22.5 s | 675 | 48 | The buzzer-beater drops, on the hardest hit |
| Close | 26.25–31 s | 788–930 | 56– | Team hug, then the team photo held 2.9 s as the song drops quiet |

The climb starts on the hit at 30.31 s (frame 225), and the close on the hit at 49.06 s (frame 788). The shot before the payoff runs 4 beats where the climb's low shots ran 2 or 3: its last half second is the ball in the air, the hold.

Fetch the two angles of the final play. "final-sideline" has its loudest moment at 512.40 s, and its sheet shows the shooter rising at 510.90 s. "final-baseline" peaks at 243.10 s. Ask when the ball goes through the net; they say 242.6 s in the baseline clip. The song went on first, with `add_media` start_seconds 0, in_seconds 22.81 and duration_seconds 31. Lay the end of the climb the same way:

```
{"project_id":"p3","expected_version":5,"items":[
  {"asset_id":"side1","track_id":"v1","start_seconds":20.625,"in_seconds":509.4,"duration_seconds":1.875},
  {"asset_id":"base1","track_id":"v1","start_seconds":22.5,"in_seconds":242.6,"duration_seconds":2.34},
  {"asset_id":"bench1","track_id":"v1","start_seconds":24.84,"in_seconds":3.2,"duration_seconds":0.94},
  {"asset_id":"jump1","track_id":"v1","start_seconds":25.78,"in_seconds":1.6,"duration_seconds":0.47}
]}
```

The sideline shot shows the rise and the ball leaving the hand, and ends as it falls. The baseline shot is a different angle, wide from behind the hoop. Both angles face the same way, so the cut doesn't flip the court.

Then add the riser and the impact from `search_stock` kind "sound". The riser is 2.1 s long and ends on the hit:

```
{"project_id":"p3","expected_version":6,"items":[
  {"stock_id":"audio:5e1c90a2","start_seconds":20.4},
  {"stock_id":"audio:b77f0d13","start_seconds":22.5}
]}
```

Next, the crowd. Mute v1 so the game clips are silent under the song, add an audio track named "Crowd" with `add_track`, and in the next call put the baseline clip's own roar on it at frame 675. Its in is 242.6 × 30 = 7278 frames. Here a3 stands for the new track's id, s1 for the song and r1 for the riser:

```json
[
  {"op":"update_track","trackId":"v1","patch":{"muted":true}},
  {"op":"add_clip","trackId":"a3","clip":{"type":"audio","assetId":"base1","start":675,"duration":113,"in":7278,"speed":1,"volume":0.6,"fadeOut":20,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"update_clip","clipId":"s1","patch":{"fadeOut":30}},
  {"op":"update_clip","clipId":"r1","patch":{"volume":0.6}}
]
```

- The real roar comes in on the cut and fades out over the celebration.
- The song fades over the last second as it falls into its quiet part. The riser sits under the music; the impact stays at 1.
- That's three effects in 31 s, and no flash: the impact and the crowd already carry the peak. Two whooshes on the fast pans in the climb would still be within budget.

Tell the person what's where, and ask them to check the payoff frame and the sound levels by ear.

## Common mistakes

- No peak. A montage that is busy all the way through has nowhere to go. Build: hold back in the opening, slow down for the hero moment, then climb to one peak.
- Two high-energy shots back to back, or three shots of the same length in a row. Both flatten the rhythm. Vary length and energy.
- Shots that fight each other. A runner going left cut to a runner going right reads as a jump. Use the frame sheets to match direction, framing and where the eye is.
- Too many sound effects. One riser into one impact is a design; a whoosh on every cut is a template. About eight effects in eighteen seconds is plenty.
- Flash frames and shakes as decoration. Use them only on the song's hardest hits, a few times a video at most.
- Ignoring the music's parts. Cut faster in the loud parts and let shots breathe in the quiet ones; the song tells you where the peak is.
- Ending mid-motion. End on a held frame of at least 0.8 s, on the last downbeat, so the montage lands.

## Before you hand it back

- One peak, about 70 to 85% in, on the song's peak part and hardest hit. Sections change on bar lines.
- No two high-energy shots back to back, no length three times running, and a hold before the payoff.
- Cuts keep direction and framing flowing. No near-identical shots side by side.
- One accent family, on few cuts. At most one flash per section, and never more than 3 flashes in a second.
- Effects are few, each with a cause on screen, and one riser into one impact.
- The last frame is settled and held at least 0.8 s, and the music ends with the picture.
- Then go through `references/final-check.md`, and say which moments you guessed and which to check by eye.
