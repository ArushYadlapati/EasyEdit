# Sound design

Read this when you add whooshes, impacts, risers or other sound effects, time them to cuts and titles, build a trailer's sound, or add echo, reverb or stereo width.

## The short version

- Use the built-in kit first. Its 25 sounds are audio clips whose assetId is an sfx: id, with no file, upload, storage or credit, in any space. Search stock sounds only for what the kit doesn't have.
- A sound has a hit: the moment it lands. Put the hit on the frame it belongs to. For a cut at frame C, start the sound at C − (its hit in frames at the project's fps).
- Give sound effects their own audio tracks, so they never fight the music for a place.
- Fewer is better. A whoosh on every cut is noise. Give a sound to the few moments that deserve weight: a title, a reveal, a big cut, the last frame.
- Levels: a hit at about 1, a whoosh or a riser at 0.6 to 0.8 when someone is talking, a drone at 0.3 to 0.5 under a voice. The voice still comes first.
- Phone speakers barely play the deepest sounds. For a short, use sfx:impact-hard, or lay it with sfx:impact-deep or sfx:sub-drop.
- A trailer's loudest moment is its title hit. Pull the music down for the second or so before it and let the hit land alone.
- Every big visual move gets a whoosh under it: a push, a whip, a title flying in. Give it enough level to be heard over the music, and duck the music a little under it and under each hit.
- A reverb or an echo rings on after its clip ends. On a trailer's big hit use a reverb's tail, not an even echo, and give that clip no fade out.
- You can't hear any of it. Say what you placed, where and how loud, and ask the person to listen once, and once on a phone.

## The kit

Every sound with its length and its hit (its anchor: the seconds from its start to the moment it lands), in seconds and in frames at 30 fps. A clip of one may run at most its length, and its hit is that many frames after its start. At another fps, multiply the seconds by that fps and round down: start = cut − floor(hit × fps), and a clip of one runs at most floor(seconds × fps) frames at speed 1.

| id | name | seconds | hit at (s) | frames at 30 fps | hit at frame | what it is for |
| --- | --- | --- | --- | --- | --- | --- |
| sfx:whoosh-short | Whoosh, short | 0.5 | 0.26 | 15 | 7 | a quick pass on a whip, a push or a fast slide |
| sfx:whoosh-long | Whoosh, long | 1.2 | 0.75 | 36 | 22 | a slower pass, a title flying in |
| sfx:whoosh-deep | Whoosh, deep | 0.9 | 0.5 | 27 | 15 | a heavy pass into a dark or big shot |
| sfx:swish | Swish | 0.25 | 0.11 | 7 | 3 | a small, light move: a sticker, a list item |
| sfx:impact-hard | Impact, hard | 1.2 | 0.016 | 36 | 0 | a title or a cut that lands, heard on any speaker |
| sfx:impact-deep | Impact, deep | 2.8 | 0.016 | 84 | 0 | a big low hit for headphones and big speakers |
| sfx:impact-metal | Impact, metal | 2.2 | 0.017 | 66 | 0 | a hit with a ring: tools, gates, machines |
| sfx:boom | Boom | 3 | 0.02 | 90 | 0 | the biggest moment of a trailer |
| sfx:sub-drop | Sub drop | 2.2 | 0.019 | 66 | 0 | weight under a hit, felt more than heard |
| sfx:stinger | Stinger | 1.8 | 0.31 | 54 | 9 | a short shock with a quick lead-in |
| sfx:riser-short | Riser, short | 1.5 | 1.44 | 45 | 43 | a quick build into a cut |
| sfx:riser-long | Riser, long | 4 | 3.94 | 120 | 118 | a long build into a title or a reveal |
| sfx:riser-tonal | Riser, tonal | 3 | 2.94 | 90 | 88 | a build with a pitch, under music |
| sfx:reverse-swell | Reverse swell | 2 | 1.96 | 60 | 58 | a soft rush that stops on the cut |
| sfx:braam-high | Horn, high | 2.5 | 0.033 | 75 | 0 | a bright trailer horn on a title |
| sfx:braam-low | Horn, low | 3 | 0.046 | 90 | 1 | the deep trailer horn, for the end card |
| sfx:heartbeat | Heartbeat | 1.9 | 0.018 | 57 | 0 | tension before a moment |
| sfx:pulse | Pulse | 2 | 0.018 | 60 | 0 | a steady low throb under tension |
| sfx:clock | Clock | 4 | 0.012 | 120 | 0 | time running out |
| sfx:drone-dark | Drone, dark | 8 | no hit | 240 | no hit | a bed under an opening or a quiet stretch |
| sfx:drone-tense | Drone, tense | 8 | no hit | 240 | no hit | a bed that holds tension |
| sfx:tick | Tick | 0.1 | 0.012 | 3 | 0 | a tiny click: a counter, a checklist |
| sfx:glitch-short | Glitch, short | 0.3 | 0.017 | 9 | 0 | a digital cut, a screen recording |
| sfx:glitch-long | Glitch, long | 0.8 | 0.02 | 24 | 0 | a longer digital stutter |
| sfx:shimmer | Shimmer | 2.5 | 0.017 | 75 | 0 | a light sparkle on a reveal or a logo |

Use one with `add_media` and the id as asset_id (`{"asset_id":"sfx:impact-deep","start_seconds":4}` starts it 4 seconds in), or `add_clip` of type "audio" with the id as assetId. `list_assets` does not list them, and `get_project` shows asset="sfx:…". An id that isn't in the kit is refused.

## Where each kind goes

The rule is always the same: start = the frame it should land on − its hit. What changes is where each kind's hit is.

- **Impacts, booms and horns** hit at their start, so they start on the cut or on the frame a title lands. At 30 fps that is the cut itself for every sound whose hit is at its start, but sfx:stinger (9 frames before it) and sfx:braam-low (1 frame before it).
- **Whooshes** pass in their middle. Start one its hit before the cut, so it passes on the cut. A short whoosh starts 7 frames before. It belongs on a fast move: a whip, a push, a slide, a title that flies in. Every big move wants one; a move with no sound under it plays as if something is missing. On a plain cut, it sounds like a mistake.
- **Risers and the reverse swell** build to their end. Start one its hit before the cut, so it reaches its top on the cut and stops a couple of frames after. A riser almost always wants an impact on the same cut, so the build lands on something.
- **The stinger** has a short lead-in, so it starts before its moment.
- **Drones** have no hit. Lay one under a stretch, at a low level, with a fadeIn and a fadeOut of about a second (30 frames at 30 fps).
- **Small sounds** (tick, swish, glitches, shimmer) go on small things: a list item appearing, a counter, a logo's sparkle. Keep them quieter than the voice.

For a shorter build than a riser's own length, cut its start off, never its end: raise its in by N frames and its start by N, so the top still lands on the cut. Use a shorter riser rather than a faster speed.

## A trailer's sound, step by step

A bike club's 30-second race-day trailer at 30 fps (900 frames). A whip at the cut at frame 90, the title "RACE DAY" lands at frame 240, and the end card starts at frame 810. First, three tracks for effects, so nothing overlaps: hits, passes and builds, and beds:

```json
[
  {"op":"add_track","track":{"id":"hits","kind":"audio","name":"Hits"}},
  {"op":"add_track","track":{"id":"passes","kind":"audio","name":"Whooshes and risers"}},
  {"op":"add_track","track":{"id":"beds","kind":"audio","name":"Beds"}}
]
```

Then the sounds. A dark drone under the opening, faded in and out. A short whoosh passing on the whip (90 − 7 = 83). A long riser building into the title (240 − 118 = 122, its top on frame 240). A hard impact on the title, with a sub drop under it for big speakers. The low horn on the end card (810 − 1 = 809), ending by the project's end:

```json
[
  {"op":"add_clip","trackId":"beds","clip":{"id":"bed1","type":"audio","assetId":"sfx:drone-dark","start":0,"duration":240,"in":0,"speed":1,"volume":0.4,"fadeIn":30,"fadeOut":30,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"add_clip","trackId":"passes","clip":{"id":"pass1","type":"audio","assetId":"sfx:whoosh-short","start":83,"duration":15,"in":0,"speed":1,"volume":0.8,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"add_clip","trackId":"passes","clip":{"id":"build1","type":"audio","assetId":"sfx:riser-long","start":122,"duration":120,"in":0,"speed":1,"volume":0.7,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"add_clip","trackId":"hits","clip":{"id":"hit1","type":"audio","assetId":"sfx:impact-hard","start":240,"duration":36,"in":0,"speed":1,"volume":1,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"add_clip","trackId":"beds","clip":{"id":"low1","type":"audio","assetId":"sfx:sub-drop","start":240,"duration":66,"in":0,"speed":1,"volume":0.8,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"add_clip","trackId":"hits","clip":{"id":"end1","type":"audio","assetId":"sfx:braam-low","start":809,"duration":90,"in":0,"speed":1,"volume":0.9,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}}
]
```

Then let the title's hit ring on past the cut in a hall:

```json
{"op":"update_clip","clipId":"hit1","patch":{"sound":{"reverb":0.4,"reverbSize":0.9}}}
```

What makes it work:

- **Space before a hit.** A hit lands harder after a moment of quiet. Before the end title's hit, take the music down over about the last second (30 frames at 30 fps), with volume keyframes on the music clip or its fadeOut, so the hit lands alone. Before a smaller hit, a dip of 10 to 15 frames is enough; bring the music back on the hit.
- **The title is the loudest moment.** Nothing before the end title's hit should be louder than it. In one trailer the opening boom came out 2.7 dB louder than the end hit (-5.6 against -8.3 dB RMS), so the trailer peaked on its first cut. Save the biggest sound and the highest volume for the title, and turn earlier hits down.
- **Whooshes that are heard.** In that trailer, whooshes at volume 0.8 over music at 0.5 rose only 2 to 4 dB above the music and were not heard as events, while the impacts that were heard rose 9 to 13 dB. With nobody talking, give a whoosh under a big move a volume of 1 or more, and duck the music under it (below).
- **One hit per moment.** The impact and the sub drop are one hit in two layers. A third layer, or a horn on the same frame, only makes it louder, not bigger.
- **The ending.** The last sound ends on the project's last frame, or rings out on silence. A sound still playing at the project's end is cut off there: in that trailer a deep impact stopped at -23 dB, and a fadeOut of 24 frames ending on the last frame brought it down to -63 dB. A fadeOut takes the clip's echo or reverb with it.

## Duck the music under effects

The editor's Duck under speech counts only voices: a kit sound is never speech to it, so the music keeps its level under every whoosh and hit. Duck it under them yourself with keyframes.volume on the music clip, where at counts from the music clip's start. Go down a little, to about half the music's volume (6 dB), not the quarter Duck under speech goes to under words, and take about 0.3 s (9 frames at 30 fps) to go down and to come back, as it does.

Say the race-day trailer has music m1 from frame 0 at volume 0.5. Under the whoosh on the whip (pass1, frames 83 to 97) it dips to 0.25 and comes back:

```json
{"op":"update_clip","clipId":"m1","patch":{"keyframes":{"volume":[{"at":74,"value":0.5},{"at":83,"value":0.25},{"at":97,"value":0.25},{"at":106,"value":0.5}]}}}
```

Send every dip in one list: a new list replaces the old one. Before the end title's hit, the keys take the music down and leave it there.

## Every kind on one project

On a project at 30 fps with an audio track a1: an impact whose hit lands on a cut at frame 120, a second audio track, a whoosh passing on a cut at frame 90 (90 − 7 = 83), a long riser stopping on a cut at frame 300 (300 − 118 = 182), and an echo on the impact. Send them one after another, or in one batch:

```json
[
  {"op":"add_clip","trackId":"a1","clip":{"id":"hit","type":"audio","assetId":"sfx:impact-deep","start":120,"duration":84,"in":0,"speed":1,"volume":1,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"add_track","track":{"id":"a2","kind":"audio","name":"Audio 2"}},
  {"op":"add_clip","trackId":"a2","clip":{"id":"pass","type":"audio","assetId":"sfx:whoosh-short","start":83,"duration":15,"in":0,"speed":1,"volume":0.8,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"add_clip","trackId":"a2","clip":{"id":"build","type":"audio","assetId":"sfx:riser-long","start":182,"duration":120,"in":0,"speed":1,"volume":0.7,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"update_clip","clipId":"hit","patch":{"sound":{"echo":0.4,"echoTime":0.25}}}
]
```

## Echo, reverb and stereo width

A video or audio clip's sound field also places it in a space. Each part is off until set, and a patch changes only the parts you name.

- **echo** (0 to 1) is how loud the repeats are, with echoTime (0.05 to 1.5 seconds between repeats, 0.3 when left out). On a shouted word, 0.2 to 0.4 at 0.2 to 0.4 s. On a trailer's impact, use a reverb instead: evenly spaced repeats tied to no tempo sound like a cheap slap, as a 0.3 s echo on one trailer's impact did.
- **reverb** (0 to 1) is how much of a room, with reverbSize (0 a small room to 1 a hall, 0.5 when left out). 0.2 to 0.4 puts a dry voice-over in a room; a hall of 0.7 to 1 suits one big trailer hit, not a voice.
- **width** runs from -1 (one channel) through 0 (as recorded) to 1 (wide). -1 sits a stereo music bed behind a voice or fixes a recording heard on one side only. 0.3 to 0.6 widens a drone or a whoosh.
- echoTime and reverbSize alone switch nothing on.
- An echo or a reverb rings on after the clip ends, over whatever comes next on its track, for up to 3 seconds, never past the project's end, and not at all when the clip has a fadeOut. To let a hit ring across a cut, give it no fade out, and leave room after it on its track.

A voice-over recorded in a closet sounds pasted on over a festival's crowd. A little room helps it sit in the picture:

```json
{"op":"update_clip","clipId":"vo1","patch":{"sound":{"reverb":0.25,"reverbSize":0.3}}}
```

## Levels and the whole mix

The kit is balanced against itself, so a hit at volume 1 and a whoosh at 0.8 already sit together. Set the voice first, the music under it (see topic "music-and-sound"), then the effects around both:

- A hit on a title with nobody talking: about 1.
- A whoosh or a riser while someone talks: 0.6 to 0.8, or lower if it hides a word.
- A drone under a voice: 0.3 to 0.5.
- Small sounds: quieter than the voice, about 0.5.

To turn everything down or up together, use `set_mix`: its volume (0 to 4, 1 when never set) scales the whole mix before the limiter. A trailer stacked with hits often wants the whole mix a little lower, not each clip:

```json
{"op":"set_mix","patch":{"volume":0.8}}
```

## Stock sounds

The kit has no real-world sounds: no crowd, rain, traffic, door, engine or bell. For those, search free stock with `search_stock` kind "sound" and a few plain words ("crowd cheering", "bike bell"). Sounds have no picture, so go by the title and the length, pick the shortest that fits, and trim it to the moment. Put it on with `add_media` and the result's stock_id. A CC BY sound's answer gives a credit line: tell the person to put it in the video's description. Stock needs the space's storage, and at most 30 stock files can be added a day.

## Checking your work

Read the project with `get_project`. Each sound shows asset="sfx:…", its start, its volume and sound={...} with its echo or reverb. Check:

- every hit's start is its moment minus its hit, at the project's fps;
- no effect overlaps another on its track, and none runs past its own length;
- a riser has something landing on its cut;
- the last sound ends by the project's last frame.

Then tell the person what you added, in times they can find: "A whoosh on the whip at 0:03, a riser into the title with a hit on it at 0:08 that echoes, and the low horn on the end card. Listen once with headphones and once on a phone." People can undo any change from the editor's Activity list.

## Common mistakes

- A whoosh on every cut. Keep them for fast moves.
- A push, a whip or a title flying in with no whoosh, or a whoosh so low under the music that nobody hears it.
- An opening hit louder than the end title's, or music left at full under the title's hit.
- A sound left running into the project's end with no fadeOut, so it is cut off loud.
- Starting a whoosh or a riser on the cut, so its pass or its top comes late. Start it its hit before.
- A riser with nothing on the cut it builds to.
- A low hit (sfx:impact-deep, sfx:boom, sfx:sub-drop) alone in a short meant for phones, where it is barely heard.
- An echo on a clip with a fadeOut, which takes the ring away, or a long reverb on a voice, which blurs the words.
- Effects on the music's track. Clips on one track can't overlap, so give effects tracks of their own.
- Speeding a riser up to shorten it. Trim its start instead.
- Searching stock for a whoosh, an impact or a riser the kit already has.
