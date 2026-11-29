# Music videos

Read this when you cut a music video, a lyric video or a performance edit to a song: planning from its measured bars and parts, picking shots, cutting on the beat, ending on the downbeat.

## The short version

- Fetch the song first with `fetch` "asset:<id>". Plan the whole edit on its bars and its parts before you place a single shot. The parts are guesses from loudness, so confirm the chorus with the person when it matters.
- Cut on bar lines. Make the big changes (new setting, new look, performance to story) every 8 or 16 bars, at the start of a part.
- Let the part set the shot length: verse 1 to 2 bars, chorus 2 to 4 beats, and 1-beat bursts only on the peak, for a bar or two.
- Don't cut on every beat. In real music videos about two thirds of cuts land on a beat. Let the rest follow movement inside the shots.
- Put the biggest moment on the part marked "← the peak" and on the hardest hits. A move meant to land on a hit starts 1 to 4 frames early.
- Fetch each clip and pick its shots by number and time. Use the frame sheet to choose strong frames and to keep similar shots apart.
- Beat time to frame: round((song start on the timeline + t − the song's in_seconds) × fps). With the song starting at its own beginning, that is round((start + t) × fps). Read fps from `get_project`.
- End on the last downbeat and hold the final shot at least 1 s while the song rings out or fades.

## Fetch the song before anything else

`list_assets` kind "audio" shows each song's tempo, such as "120 BPM", or "not measured yet". Read the song with `fetch` "asset:<id>". It gives the tempo and how steady the beat is; the first and last beat and the time every bar starts, in seconds into the file; the song's parts by loudness (quiet, medium or loud, with an energy from 0 to 1, the jump from the part before, and "← the peak" on the loudest); and the hardest hits.

If it says "Not measured yet", ask the person to open the editor for a minute (it measures media while someone who can edit has it open), then fetch again. Until then, ask for the tempo and where the chorus starts, or for B markers on the beats.

Read the beat line before you trust the grid:

- "a steady beat": cut on the bars and beats as listed.
- "a fairly steady beat": use the bars, and check the hits against the parts.
- "a loose beat: check by ear": the grid may be invented. Cut on the part changes and the hits instead, and ask the person to mark the beats they care about.
- A tempo that doesn't fit the song (a slow ballad read as 150 BPM) is often counted double. Treat every second beat as the beat, which makes each bar twice as long. Say what you assumed.

Use the listed bar times, not BPM arithmetic. They were measured, and a song can drift a little from a round tempo.

## Read the parts as a map

The parts come from loudness alone. A quiet part might be a verse, an intro or a breakdown. Use the order and the jumps to make a guess, then say it as a guess ("the loud part at 1:04 looks like the chorus").

| What fetch shows | Often | How to cut it |
|---|---|---|
| The first part, quiet | Intro | Slow. One or two shots across 2 to 4 bars, or one held image. |
| Quiet or medium after the intro | Verse | Shots of 1 to 2 bars. Movement inside the shot carries it. |
| A short medium part (4 to 8 bars) with a + jump, right before the peak | Build, pre-chorus | Tighten: 2-beat shots, then 1-beat shots in its last bar. |
| Loud, "← the peak" | Chorus or drop | 2 to 4 beats a shot. The biggest change lands on its first downbeat. |
| Loud again later, at a similar energy | A later chorus | The same home setting as the first chorus, pushed further. |
| Quiet, with a big − jump, past halfway | Bridge, breakdown | The slowest shots of the video. A good place for a title or one long hold. |
| The last part, quiet | Outro | Wind down. End on a shot that echoes the opening. |

Each part is a chapter. Change the setting, the look or the approach at a part's first bar, not in the middle of one. Inside a part, change on phrases: groups of 4 or 8 bars. For short pieces, start the song at a strong bar, not 20 seconds into a quiet build.

## Shot length by part

A beat lasts 60 ÷ BPM seconds and a bar four of those. Convert to frames with the project's fps.

| Part | A shot lasts | 90 BPM | 120 BPM | 140 BPM |
|---|---|---|---|---|
| Intro, bridge | 2–4 bars | 5.3–10.7 s | 4–8 s | 3.4–6.9 s |
| Verse | 1–2 bars | 2.7–5.3 s | 2–4 s | 1.7–3.4 s |
| Build | 2 beats, then 1 | 1.3 → 0.67 s | 1 → 0.5 s | 0.86 → 0.43 s |
| Chorus | 2–4 beats | 1.3–2.7 s | 1–2 s | 0.86–1.7 s |
| Peak burst | 1 beat, for 1–2 bars only | 0.67 s | 0.5 s | 0.43 s |

At 120 BPM and 24 fps, a beat is 12 frames and a bar 48. At 30 fps, 15 and 60.

- Mix lengths inside a part. Never run the same length three times in a row.
- Inside the chorus, hold one shot through the hook line: a full bar or two on the singer. Everything around it can move; the hook needs one place for the eye to rest.
- A 1-beat burst for longer than two bars stops reading as energy and starts reading as noise. Save it for the peak.
- Don't keep one treatment (the same framing and rhythm) going for more than about 6 seconds. To fill a long part, add a hold or a new setting, not slower moves.

## Cutting on the beat, but not every beat

- Downbeats (the first beat of a bar) carry the big things: a part change, a title, the cut to the band at the chorus, a reveal. Other beats carry angle changes.
- About two thirds of the cuts on the beat is a good target. Let the other third follow the picture: a head turn, a hand hitting a string, a car passing a light. Often the best sync is an action inside the shot landing on the beat, not the cut itself.
- Put a cut on the beat's frame, or one frame earlier if it feels late.
- A move meant to land on a hit (a snap zoom, a whip) starts about 40 to 190 ms early, which is 1 to 4 frames at 24 fps and 1 to 6 at 30, and arrives on the hit frame. The hit itself is instant: easing into it softens it.
- In a performance shot, only its in point decides the lip sync. Never nudge it to make a cut fit the beat; move the cut instead.

Turning a time into a frame:

- `get_project` shows the song clip's start and its in=, where its footage starts.
- frame = round((the song clip's start + t − in) × fps), with every time in seconds and t taken from fetch.
- Say the song starts at 0 on the timeline with in_seconds 48.42, at 24 fps. The bar at 64.42 s lands at round((0 + 64.42 − 48.42) × 24) = frame 384. The beats after it, at 64.92, 65.42 and 65.92 s, land on frames 396, 408 and 420.
- Work out each frame from its own time. Never keep adding a rounded beat.

## Pick the shots from each clip

Fetch every video before you place it. For a video, fetch gives its shots, numbered, with start and end times; its average colour; its sound and loudest moments; and a sheet of up to 12 frames as a picture, each labelled with its time.

- Choose a shot by its number, then take a piece of it with `add_media` in_seconds and duration_seconds. Start at least 0.2 s after the shot's start and end at least 0.2 s before its end. Measured cuts can be a frame or two off, and a stray frame of the next shot flashes on screen.
- A phone clip is usually one shot. Use the sheet's times and the loudest moments to find where things happen, and skip the first and last 0.5 s, where the camera wobbles.
- Use the sheet to pick the strongest frames first: sharp, well lit, a clear subject, a face you can read. It shows only some moments, so prefer shots you've seen, or ask what's in the others.
- Keep similar shots apart. Two frames with the same framing, the same subject in the same place and the same colour read as a jump cut back to back. Put a different size or angle between them.
- Keep a run of shots close in brightness. Fast cuts between very dark and very bright shots flash; the "accessibility" topic has the limit.

## Performance, narrative or lyric

**Performance.** The band or singer plays to the song. Cut performance first, because lip sync has to be exact, then lay the story shots around it.

- To sync a take, fetch it and compare its loudest moments with the song's hardest hits. If the take is loudest at 66.92 s and 82.92 s and the song's hits are 64.42 s and 80.42 s, the take runs 2.50 s ahead. A performance shot then starts at in_seconds = the song's time at that point + 2.50. Check two or three matches agree, then ask the person to check one chorus shot by eye.
- Set the take's volume to 0, or mute its track. The song carries the sound.
- Never change a performance shot's speed. It breaks the sync.

**Narrative.** A story told in pictures. Verses lean story, choruses lean performance. Let a story shot run its action through to the end before you cut.

**Lyric.** Words on screen. Put lyrics up only when the person asks for them. See "Words on screen" below.

Most music videos mix the first two. Pick the balance per part, and keep it the same each time that part comes back.

## Speed

`update_clip` with speed keeps the clip's length and shows more or less footage. Use at most one speed change per part, on the peak or the single best action moment. Slow motion (0.5) looks smooth only on footage filmed in slow motion, so ask first. The file must hold duration × speed of footage from the clip's in point, or the change is refused. The "montage" topic shows a speed step built from pieces.

## Words on screen

- Titles and lyrics follow the "on-screen-text" rules: on screen for at least the larger of 1.5 s and words ÷ 3 seconds, about six words a line at most, split longer lines.
- A lyric line starts on the beat where it is sung and holds at least one beat. You can't hear the words, so ask for the lyrics and when each line starts, or for B markers on each line.
- Keep text inside the safe area. In 9:16 that's y between 0.14 and 0.65 and x between 0.06 and 0.94 by default, or the project's own "Safe area" line.
- Use one font and one place for every lyric line, so the viewer's eye knows where to look. Give them one entrance animation, under 12 frames.
- Don't turn captions on for the song itself. Sung words make poor captions.

## Worked example: a 50-second Short for a band

The Low Tides want a vertical teaser of their single "Night Drive". The project is short_9x16 and its first line says 24 fps.

`list_assets` shows the song ("night-drive-master", 3:05, 120 BPM), a full performance take ("perf-take", 3:12, 1 shot, with sound) and a phone edit of the drive ("car-night-reel", 0:42, 9 shots). Fetch the song. Shortened, it reads:

```
Music: 120 BPM, a steady beat (0.71). A beat every 0.50s, a bar (4 beats) every 2.00s.
First beat 0.42s, last 182.92s; 366 beats.
Bars start at (seconds): 0.42 2.42 4.42 … 46.42 48.42 50.42 … 64.42 66.42 …
Parts of the song (by loudness; quiet parts are often a verse or intro, the loudest the chorus or drop):
  0.42–16.42s quiet (energy 0.2)
  16.42–48.42s medium (energy 0.48, +0.28 from the part before)
  48.42–64.42s medium (energy 0.63, +0.15 from the part before)
  64.42–96.42s loud (energy 0.93, +0.3 from the part before) ← the peak
  96.42–128.42s medium (energy 0.5, -0.43 from the part before)
  128.42–144.42s quiet (energy 0.27, -0.23 from the part before)
  144.42–176.42s loud (energy 0.9, +0.63 from the part before)
  176.42–184.50s quiet (energy 0.15, -0.75 from the part before)
Hardest hits (land a cut, a title or an impact here): 64.42s (1), 80.42s (0.86), 144.42s (0.94).
```

Reading it: an 8-bar intro, a 16-bar verse, an 8-bar build, a 16-bar chorus (the peak), a second verse, an 8-bar bridge, a last chorus and an outro. Ask: "The loud part at 1:04 looks like the chorus. Is that right?" They say yes.

The plan takes the build and the first chorus, file time 48.42 to 96.42 s, then one held bar to end. Song start 0, in_seconds 48.42, so timeline seconds = file time − 48.42, and each bar is 48 frames.

| Timeline | Frames | Song | Cutting |
|---|---|---|---|
| 0–16 s | 0–384 | Build, 8 bars | Story shots of 1 to 2 bars, tightening to 1 beat in the last bar |
| 16 s | 384 | Chorus downbeat, hardest hit | Hard cut to the band, wide |
| 16–32 s | 384–768 | Chorus, first half | Performance, 2 to 4 beats; the hook held 2 bars on the singer |
| 32 s | 768 | Hit 80.42 | Snap zoom in a held wide shot |
| 32–48 s | 768–1152 | Chorus, second half | Performance, closer; a 1-beat burst in its last bar only |
| 48–50 s | 1152–1200 | Next downbeat | The empty road again, held, song fading |

Fetch "car-night-reel": shot 2 is 3.80–6.10 s (streetlights overhead), 3 is 6.10–11.40 s (the road from the bonnet), 4 is 11.40–13.00 s, 5 is 13.00–17.20 s (hands on the wheel), 7 is 21.90–27.50 s (the singer at the window), 8 is 27.50–29.00 s and 9 is 29.00–42.00 s (the car pulling away). On the sheet, shots 3 and 9 are both wide and dark blue, so they are the opening and the ending, never neighbours. Fetch "perf-take": its loudest moments are 66.92 s and 82.92 s, 2.50 s after the song's hits, so a performance shot at timeline T starts at in_seconds T + 48.42 + 2.50.

Lay the build with `add_media` (expected_version from `get_project`):

```
{"project_id":"p1","expected_version":3,"items":[
  {"asset_id":"song1","start_seconds":0,"in_seconds":48.42,"duration_seconds":50},
  {"asset_id":"reel1","track_id":"v1","start_seconds":0,"in_seconds":6.3,"duration_seconds":4},
  {"asset_id":"reel1","track_id":"v1","start_seconds":4,"in_seconds":13.6,"duration_seconds":2},
  {"asset_id":"take1","track_id":"v1","start_seconds":6,"in_seconds":56.92,"duration_seconds":3},
  {"asset_id":"reel1","track_id":"v1","start_seconds":9,"in_seconds":22.2,"duration_seconds":3},
  {"asset_id":"take1","track_id":"v1","start_seconds":12,"in_seconds":62.92,"duration_seconds":2},
  {"asset_id":"reel1","track_id":"v1","start_seconds":14,"in_seconds":4.2,"duration_seconds":1},
  {"asset_id":"reel1","track_id":"v1","start_seconds":15,"in_seconds":27.9,"duration_seconds":0.5},
  {"asset_id":"reel1","track_id":"v1","start_seconds":15.5,"in_seconds":11.8,"duration_seconds":0.5}
]}
```

That's 2 bars, 1 bar, 6 beats, 6 beats, 4, 2, 1 and 1 beat: tightening into the chorus, with no length three times running. The cut at 9 s falls on beat 3 of a bar, not a bar line, which is fine for an angle change.

Lay the chorus the same way in a second call: performance shots from "take1" at in_seconds T + 50.92, with three short story shots from the reel in the first half. Make the shot from 30 to 34 s one wide performance shot, so the hit at 32 s can land inside it. Then, with the ids the result gave you (c10 for that shot, c22 for the last shot, s1 for the song), finish in one `edit_timeline` call:

```json
[
  {"op":"update_track","trackId":"v1","patch":{"muted":true}},
  {"op":"update_clip","clipId":"s1","patch":{"fadeIn":5,"fadeOut":48}},
  {"op":"update_clip","clipId":"c10","patch":{"keyframes":{"scale":[{"at":45,"value":1,"ease":"ease_out"},{"at":48,"value":1.12}]}}},
  {"op":"update_clip","clipId":"c22","patch":{"transitionOut":{"kind":"fade","frames":12}}}
]
```

- Muting v1 silences the take and the reel, so the song alone carries the sound.
- The song starts mid-song, so a 5-frame fade in (about 0.2 s) takes off the click. It fades out over the last bar.
- c10 starts at frame 720. Its zoom starts 3 frames (125 ms) before the hit at 768 and arrives on it: the one accent in the video. Every cut stays a hard cut.
- The last shot, the car pulling away, echoes the opening road and holds 2 s.

Tell the person: the song runs from the build through the first chorus, cuts land on the bars, the band comes in on the chorus downbeat, and one zoom marks the hit at 32 s. Ask them to check the lip sync on one chorus shot.

## Common mistakes

- Cutting on every beat. It reads as a metronome, not an edit. Most cuts land on bars or on the beats that carry a change in the song; the drop gets its burst for a bar or two, then the cutting opens up again.
- Planning before fetching the song. Without its bars and parts, cuts land between beats and the biggest shot misses the peak. Fetch the song first, every time.
- Forgetting the song clip's in point. Times from `fetch` are seconds into the file. If the song starts partway in, take that off before turning a beat into a timeline frame.
- Treating the measured parts as the song's real sections. They are runs of bars by loudness. A quiet bridge and a quiet verse look alike; when the structure matters, ask.
- The same kind of shot back to back. Use the frame sheets to alternate wide and close, still and moving, performer and story.
- A transition on every change. Hard cuts carry a music video. Save a transition for one or two moments the song itself marks.
- Lyric text that can't be read. A line on screen needs 0.5 s plus 0.3 s a word, inside the safe area; a line that flashes by is noise.
- Ending on a cut-off note. End on the last downbeat and let the song's tail ring out, or fade it over a bar.

## Before you hand it back

- Every big change sits on a part's first bar, and the peak's first downbeat has the biggest one.
- No run of 1-beat cuts longer than two bars, and no length three times running.
- Performance shots are in sync and at speed 1. Their sound and the b-roll's are off.
- Text holds long enough to read and sits in the safe area. No captions on the song.
- No more than 3 flashes in any second.
- The last shot starts on a downbeat, holds at least 1 s, and the song ends on the video's last frame.
- Then go through `references/final-check.md`, and tell the person which parts you guessed and which cuts to check by eye.
