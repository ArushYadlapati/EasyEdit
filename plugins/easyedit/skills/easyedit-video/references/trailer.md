# Trailers and teasers

Read this when you cut a trailer or teaser: for a film, an event, a product launch, a game or a channel, from a 15-second social teaser to a two-minute trailer.

## The short version

- A trailer is a promise, not a summary. Build it in acts: a cold open, the world with a deliberate lull, the escalation, a climax montage, a beat of silence, black, the title card, and an optional last shot (the "button").
- Never resolve anything. No twist, no winner, no ending, no final score.
- Plan the music first: about three cues, one per act, or one song whose quiet, medium and loud parts become the acts. `fetch` "asset:<id>" gives a song's parts, bars and hardest hits.
- Put title cards on black, on a hit or in a quiet stretch. Hold each for 0.5 s plus 0.3 s a word, never under 1.5 s. The main title holds at least 2 s.
- Put one second of silence just before the part `fetch` marks "← the peak". That gap makes the drop land.
- Pick the cold open and the button from the frame sheet: the most striking frames, not the first shot in the file.
- Hard cuts carry it. One font for every card, wide tracking, titles that stay still.
- Teasers run 15 to 30 seconds, full trailers 60 to 150. A social cut works muted: captions on the lines, the story in the cards.
- Frames are seconds × the project's fps from the first line of `get_project`. The example below is a 24 fps film: 2 s is 48 frames there, 60 at 30 fps.

## The shape

The shares below are for a full trailer of 60 to 90 seconds. Scale them for other lengths.

| Part | Share | What it does |
| --- | --- | --- |
| Cold open | 5–10% | One arresting image or line before anything is explained. 2 to 5 s in a teaser |
| Act 1: the world | 15–20% | Who, where, what normal looks like. It ends on a lull: a held, quiet shot where nothing happens |
| Act 2: escalation | 30–35% | The conflict arrives. Mini-scenes of 2 or 3 shots: a line, then a picture beat |
| Silence | 1–2% | 0.5 to 1.5 s of near-silence: a held face, a breath |
| Act 3: climax montage | 15–20% | The strongest shots, getting shorter, on the loudest music |
| Black and title | 5% | Music stops, cut to black, the title |
| Button | 0–5% | One more shot after the title: a joke, a shock, a hint. Optional |
| Date card | 3–5% | When and where, or "Wishlist now", "Subscribe" |

The lull matters. A trailer that is exciting the whole way through isn't exciting; Act 1's quiet last shot gives Act 2 something to rise from.

The climax shows the stakes at their highest, then cuts away: not who wins, what's in the box or how it ends. If a shot might give something away, ask.

## Kinds of trailer

The same acts work for anything with a reveal coming.

| Kind | Length | The promise | How the acts map |
| --- | --- | --- | --- |
| Short film | 60–120 s | A story's question | World, conflict, climax, title, screening date |
| Event (tournament, show, festival) | 30–60 s | What being there feels like | Last year's quiet start, the build, the biggest moment, date and place |
| Product launch | 30–90 s | The problem it ends | The old way, a glimpse, proof in a fast montage, name and launch date. Save the full reveal for launch day |
| Game | 60–90 s | How it plays | The world, mechanics in real gameplay (not only menus and art), the hardest fight, title, platforms, date |
| Channel trailer | 30–60 s | What a subscriber gets | A face and the channel's name in the first 5 s, three to five best moments, when videos come out, the ask |

## Plan on the music

**Find candidates.** The person's own songs from `list_assets` kind "audio", or `search_stock` with kind "music" and two or three words: "cinematic tension build", "dark ambient pulse". Ask when there's a real choice.

**Read each one** with `fetch` "asset:<id>". A song that suits a trailer climbs: quiet, then medium, then loud, with a clear jump into the loud part:

```text
Music: 120 BPM, a steady beat (0.58). A beat every 0.50s, a bar (4 beats) every 2.00s.
Bars start at (seconds): 0.50 2.50 4.50 6.50 8.50 …
Parts of the song (by loudness; quiet parts are often a verse or intro, the loudest the chorus or drop):
  0.50–24.50s quiet (energy 0.16)
  24.50–48.50s medium (energy 0.48, +0.32 from the part before)
  48.50–72.50s loud (energy 0.9, +0.42 from the part before) ← the peak
  72.50–88.00s quiet (energy 0.2, -0.7 from the part before)
Hardest hits (land a cut, a title or an impact here): 24.50s (0.8), 44.50s (0.7), 48.50s (1).
```

That is a plan: the quiet part is Act 1, the medium part Act 2, the peak Act 3, and the hits are where cards land. If it says "a loose beat: check by ear", cut on parts and hits, not single beats. A stock song you just added says "Not measured yet" until someone who can edit has the editor open for a minute; ask them to, then read it again.

**Three cues or one.** If you cut between pieces of music, change at an act break, under a card on black or on a hit, never inside a mini-scene. One song used part by part is simpler and usually sounds better.

**File time is not timeline time.** A song placed at start_seconds S with in_seconds I plays its moment t at S + t − I on the timeline; the frame is round((S + t − I) × fps). Start the song on a bar so the bar lines stay where `fetch` says.

**The silence before the drop.** End the music about 1 second before the peak's start (two beats at 120 BPM) and start it again exactly on the peak: two music clips with nothing between them. Hold a face or a still frame over the gap. One silence per trailer.

**The hard out.** End the climax on a bar line and cut to black on the same frame. A 2-frame fadeOut takes the click off without softening it.

## Pick the shots

`fetch` on a video gives its shots, numbered, with start and end seconds, and a sheet of up to 12 frames, each labelled with its time.

- **The cold open** is the most arresting frame on the sheet: a silhouette, a face mid-reaction, the strangest image. Find which shot holds that time.
- **The button** is the next most surprising frame, saved for after the title. It can be funny or unsettling, but it can't answer the question.
- **The climax** takes the frames with the most movement and the biggest stakes, 1 to 2 seconds of each shot.
- Never use a raw shot whole. Set in_seconds 0.1 to 0.2 s after the shot's start, so you don't catch the frame before the cut.
- For shots between the sheet's 12 frames, go by the shot list, names and caption lines, and ask.
- `fetch` counts frames at 30 fps. Work from its seconds and the project's fps.

**Shot lengths.** Act 1: 2.5 to 4 s. Act 2: from about 3 s down to 1.5 s. Climax: 1.5 s down to 0.5 s, on the beat grid, where a beat is fps × 60 ÷ BPM frames. Count each beat from the first rather than adding a rounded beat over and over. Never run the same length three times in a row.

## Dialogue as the hook

- Turn captions on for clips with dialogue (`update_clip` with captions true) and read the lines in `get_project`. With no saved captions, ask the person to press Auto captions, or to tell you the lines.
- The best cold open is often one line over one image.
- In Act 2, give each mini-scene one line, then let a picture answer it.
- Cut in the quiet stretches `fetch` lists. Never inside a word.
- Duck the music to about 0.25 under each line and back to 0.7 after (see references/music-and-sound.md).
- Lines in a film or game trailer can come from different scenes. For a documentary, an event or real people, don't stitch words into something nobody said.

## Title cards

- Put them on black: leave the main video track empty under the card. Behind every track the frame is black.
- Bring them in on a hit or in a quiet stretch. On a hit, cut the card in on the hit's frame with no animation in, and fade it out over about 6 frames.
- Hold each for 0.5 s plus 0.3 s a word, at least 1.5 s, plus the frames of any fade. The main title holds 2 to 3 s.
- One card per act break: two or three in a one-minute trailer, three to five in two minutes. Two to four words each, with at least two shots between cards.
- One font for every card: the brand kit's title font, or one display face such as Oswald, Bebas Neue or Playfair Display. All caps is optional; if you use it, type the capitals and set `letterSpacing` 0.1 to 0.2.
- Small and centered. On a 1080-high frame, about 56 px for a card and 96 px for the title: 5% and 9% of the height.
- Once a card lands, it stays still. No shake, pulse or slow scale.

| Words | Hold | Frames at 24 fps | Frames at 30 fps |
| --- | --- | --- | --- |
| 1 to 3 | 1.5 s | 36 | 45 |
| 4 | 1.7 s | 41 | 51 |
| 5 | 2.0 s | 48 | 60 |
| 7 | 2.6 s | 63 | 78 |

## Sound effects

Take them from the built-in kit first: audio clips whose assetId is an sfx: id, with no file. Topic "sound-design" lists each one's length and hit (the moment it lands) and builds a trailer's sound step by step. `search_stock` kind "sound" ("deep boom impact", "low riser") is for what the kit doesn't have.

- One impact on the title, perhaps one on the drop. At most one riser into one impact per trailer.
- Every effect has a cause on screen. No whoosh on every cut.
- Start an impact on the cut's frame or one frame after. A frame late feels right; a frame early feels wrong.
- The title's hit is the loudest moment, and earlier hits sit lower. Duck the music a little under each hit and pull it down for the second before the title's (topic "sound-design" has the levels). Ask the person to listen once.

Hard cuts, black and silence do most of the work. For one or two moments, a light clip (a flare, a light leak, rays, embers or dust) over a shot, or a glow on the picture, adds to it: topic "light-and-effects". The main title can take a glow, a build letter by letter and a shine across its letters: topic "on-screen-text" designs a trailer title step by step.

## The social cut

A trailer for Reels, Shorts or TikTok is its own edit in short_9x16. Make it in its own project with `create_project`.

- The title comes before the 5-second mark.
- It works muted: captions on every line, cards telling the story.
- Cards and captions stay inside the safe area (see references/platforms.md).
- Frame 0 is a real picture with the hook on it, never black (see references/hooks.md).

| Time | Frames (30 fps) | Beat |
| --- | --- | --- |
| 0–3 s | 0–90 | Cold open: the line, captioned, over the strongest frame |
| 3–5 s | 90–150 | The title on black, on a hit |
| 5–14 s | 150–420 | Escalation: 4 to 6 shots, 2.5 s down to 1.5 s, one more line |
| 14–15 s | 420–450 | Silence: a held face |
| 15–21 s | 450–630 | The peak: 6 to 8 shots on the beat |
| 21–24 s | 630–720 | Black, then the date or "Full trailer on YouTube" |

## A worked example

A school film club's short, "The Keeper", 16:9 at 24 fps, wants a 60-second trailer: 1440 frames. `list_assets` shows "keeper-selects" (a7, 3:10, 58 shots) and "northlight-score" (a3, 120 BPM, the song above). `fetch` on a7 gives, in part:

```text
Picture: 58 shots, 18.3 a minute; the first runs 4.20s, the middle length is 2.90s.
  14. 38.60–43.30s (4.70s)
  57. 181.30–186.10s (4.80s)
Colour on average: dark, muted, cool (brightness 0.24, saturation 0.18, warmth -0.21).
A sheet of 12 frames follows as a picture, each labelled with its time: 8.00s, 24.00s, 40.00s, … 184.00s.
```

On the sheet, 40.00 s is a silhouette in the dark lamp room (shot 14) and 184.00 s is the lamp flaring on by itself (shot 57): the cold open and the button. The song goes in at 6.0 s with in_seconds 12.5, a bar start, so file time t lands at t − 6.5 s: the hits at 18.0 and 38.0 s, the peak at 42.0 s.

| Time | Frames | Beat |
| --- | --- | --- |
| 0–6 s | 0–144 | Cold open: shot 14 with "Nobody's kept that light in forty years.", then her face. No music |
| 6–18 s | 144–432 | Act 1 on the quiet part: shots of 3.5, 2.5, 3 and 3 s, the last one the lull |
| 18–20 s | 432–480 | On the hit, on black: "SOME LIGHTS" |
| 20–38 s | 480–912 | Act 2 on the medium part: three mini-scenes, 3 s down to 1.5 s |
| 38–40.5 s | 912–972 | On the hit, on black: "ARE KEPT FOR A REASON" |
| 40.5–42 s | 972–1008 | Her face: "Then who's been lighting it?" Music out at 41.0 s |
| 42–52 s | 1008–1248 | Climax on the peak: 11 shots of 36, 24, 36, 24, 12, 24, 12, 24, 12, 12 and 24 frames |
| 52–55 s | 1248–1320 | Music out, black, "THE KEEPER", one low boom |
| 55–57.5 s | 1320–1380 | Button: shot 57 |
| 57.5–60 s | 1380–1440 | On black: "JUNE 12\nWESTFIELD ARTS CENTER" |

Lay the picture with two `add_media` calls (20 items at most each). Give start_seconds to each item after a card, so the black stays under it:

```text
add_media: {asset_id "a7", in_seconds 38.8, duration_seconds 4.0}, {asset_id "a7", in_seconds 52.3, duration_seconds 2.0}, … {asset_id "a7", start_seconds 20.0, in_seconds 61.2, duration_seconds 3.0}, …
add_media: {asset_id "a7", start_seconds 42.0, in_seconds 101.4, duration_seconds 1.5}, … {asset_id "a7", start_seconds 55.0, in_seconds 181.5, duration_seconds 2.5}
add_media: {asset_id "a3", start_seconds 6.0, in_seconds 12.5, duration_seconds 35.0}, {asset_id "a3", start_seconds 42.0, in_seconds 48.5, duration_seconds 10.0}
```

The first music clip ends at file time 47.5, where the song already thins out. Then one `add_text` call for the two cards, the title and the date card, preset "title", with start_seconds and duration_seconds from the table. With the ids from the results (c40 to c43 for the text, c30 and c31 for the music), one `edit_timeline` batch sets the type:

```json
[
  {"op":"update_clip","clipId":"c40","patch":{"style":{"fontFamily":"Oswald","fontWeight":400,"fontSize":56,"letterSpacing":0.15},"animationOut":{"preset":"fade","frames":6}}},
  {"op":"update_clip","clipId":"c41","patch":{"style":{"fontFamily":"Oswald","fontWeight":400,"fontSize":56,"letterSpacing":0.15},"animationOut":{"preset":"fade","frames":6}}},
  {"op":"update_clip","clipId":"c42","patch":{"style":{"fontFamily":"Oswald","fontWeight":500,"fontSize":96,"letterSpacing":0.2}}},
  {"op":"update_clip","clipId":"c43","patch":{"style":{"fontFamily":"Oswald","fontWeight":400,"fontSize":48,"letterSpacing":0.15},"animationOut":{"preset":"fade","frames":6}}}
]
```

The next shapes the music: a soft start, a quick cut into the silence, a hard out on the bar at 52 s, and a duck under an Act 2 line spoken from 26.0 to 27.5 s. c30 starts at frame 144, so the line sits at 480 to 516 inside it:

```json
[
  {"op":"update_clip","clipId":"c30","patch":{"fadeIn":12,"fadeOut":4,"keyframes":{"volume":[{"at":0,"value":0.7},{"at":471,"value":0.7},{"at":480,"value":0.25},{"at":516,"value":0.25},{"at":525,"value":0.7}]}}},
  {"op":"update_clip","clipId":"c31","patch":{"volume":0.8,"fadeIn":0,"fadeOut":2}}
]
```

Turn each montage shot's own sound down, like `{"op":"update_clip","clipId":"c18","patch":{"volume":0.2}}`. Last, one low boom from the kit on its own audio track: an audio clip with assetId "sfx:boom" from frame 1248, the title's first frame (its hit is 0 frames in at 24 fps), 72 frames long, at volume 1 with no fade out. Topic "sound-design" shows the add_clip. Then tell the person the black under the cards is on purpose, which sheet frames you chose and why, and ask them to listen to the silence and the boom once.

## Common mistakes

- Telling the whole story in order, ending included. A trailer asks; it never answers.
- Excitement from the first second to the last, with no lull for Act 2 to rise from.
- Cards held too briefly, or three in a row with no footage between them.
- A different font, size or animation on every card, or a pulse or slow zoom on the title.
- Music that fades out under the title instead of stopping on a bar line.
- Closing the black under the cards as if they were gaps.
- Cutting a line mid-word, or stitching real people's words into something they never said.
- A social cut that only works with sound, or whose title arrives after 5 seconds.

## Before you hand it back

- Read the project with `get_project`. The length is right, and nothing is resolved.
- Each card holds its reading time, sits on black, and lands on a hit or a quiet stretch.
- The silence sits just before the peak, and the music stops on a bar under the cut to black.
- The only black is the black you meant.
- Then run the last pass in references/final-check.md, and say which checks need the person's eyes and ears.
