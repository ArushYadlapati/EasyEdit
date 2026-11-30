# Speed and time

Read this when you slow a clip down or speed it up, play it backward, hold a frame, smooth slow motion, or ramp a clip's speed as it plays.

## The short version

- speed on a video or audio clip: 1 as recorded, 0.5 half speed (slow motion), 2 twice as fast. A video can also play backward (below 0) or hold one frame (0).
- A speed never changes a clip's length. Slowed down, the same clip shows less of its footage. To keep all of it, make the clip longer by the same factor with `trim_clip`.
- A clip with one speed uses in + duration × speed frames of its file, and that must fit inside the file.
- Speeding up: trim first, then set the speed. Slowing down: set the speed, then lengthen. Then no step ever asks for footage the file doesn't have.
- Smooth slow motion is `frameBlend` true on a slowed video. It blends neighbouring frames and makes none, so say "smoother", never "more frames".
- A speed ramp is keyframes on speed (0.1 to 16) on a clip that plays forward. It doesn't change the length either: work out the footage it uses, and trim to fit.
- The sound keeps its pitch at any speed and along a ramp. A video played backward or held has no sound.
- Use speed for a reason: slow motion on the one moment that matters, fast motion to get through a process. Not on every clip.

## One speed

Slow motion makes a moment last: the goal, the jump, the first bite. Fast motion gets through a process: dough rising, a bike built, a room cleaned.

- 0.6 to 0.8 slows footage shot at an ordinary 30 frames a second and still looks smooth. At 0.5 and below each frame shows two or more times, so movement steps; turn on `frameBlend` (below), or ask whether the clip was shot at 60 or 120 frames a second.
- 2 to 8 is a quick process. Past about 8 it reads as a timelapse; that's fine for clouds or a build, not for people talking.
- A video's sound plays at the clip's speed with its pitch kept, so fast speech still sounds like the person, only rushed. For fast motion, set the clip's volume to 0 and let the music carry it.

A soccer club's goal is a 2-second clip (c7) at frame 600, from 3.0 s into its file (in 90 at 30 fps). At half speed it would show only the first second of the goal, so make it twice as long, smoothed:

```json
[
  {"op":"update_clip","clipId":"c7","patch":{"speed":0.5,"frameBlend":true}},
  {"op":"trim_clip","clipId":"c7","edge":"end","to":720}
]
```

A cooking creator's 12 seconds of stirring (c3, 360 frames from in 0, starting at frame 150) should take 3 seconds. Trim it to 90 frames first, then play it 4 times as fast: 90 × 4 = 360 frames of footage, the whole take:

```json
[
  {"op":"trim_clip","clipId":"c3","edge":"end","to":240},
  {"op":"update_clip","clipId":"c3","patch":{"speed":4,"volume":0}}
]
```

To fit a clip to a set length, speed = the footage you want to show ÷ the length. 150 frames of footage in 100 frames is speed 1.5.

A lengthened clip can't grow into the clip after it on the same track. If one follows, move it (and everything after it) later first, starting with the last one.

## Backward and held

- **Backward**: a speed below 0 plays the clip in reverse. Then in is the latest frame of the file it shows, and it plays down from there. A clip that showed the file's frames 120 to 179 at speed 1 plays the same frames backward with speed -1 and in 179.
- **Held**: speed 0 shows the one frame at in for the whole clip, a freeze frame.
- Neither has sound or takes speed keyframes, and `frameBlend` does nothing on them. Audio clips and images can't go backward or hold.

A bike shop's trick (c4: frames 300 to 360 of the timeline, in 120) plays again in reverse right after it, on frames 360 to 420 of the same track, from the same file:

```json
{"op":"add_clip","trackId":"v1","clip":{"type":"video","assetId":"asset4","start":360,"duration":60,"in":179,"speed":-1,"volume":0,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}}
```

A freeze at the end of a clip holds its last frame while a title lands. The goal celebration (c8) runs from frame 300 for 90 frames from in 120, so its last frame of footage is 120 + 90 − 1 = 209. Hold it for 2 seconds after the clip, on the same track:

```json
{"op":"add_clip","trackId":"v1","clip":{"type":"video","assetId":"asset8","start":390,"duration":60,"in":209,"speed":0,"volume":0,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}}
```

Use the clip's own assetId from `get_project` (asset4 and asset8 stand in for it here), and give the new clip the clip's transform and the look `get_project` shows on it: `adjust`, `grade`, `blend`, `chroma`, `mask`, `rounding`, `motionBlur`, `tilt` and `depth`, each at its value on that frame where it is keyed. Without them a graded or tilted shot jumps to plain at the cut. In the editor, Reverse and Freeze frame do the same for the person, and Freeze frame pushes the rest of the track later.

## Smooth slow motion

`frameBlend` true on a video that plays forward slower than recorded mixes the two nearest frames of its file for each picture, by where the moment falls between them. Slowed footage then moves evenly instead of in steps.

- It is frame blending, not new frames. Fast movement (a ball, a whip pan, hands) shows a faint double image. For those, a speed nearer 1, or footage shot at a higher frame rate, looks better.
- On footage shot at more than 30 frames a second, the export draws such a clip from the original file, where the browser can read it, so its own extra frames are used. The preview plays a lighter copy, so it may look less smooth than the export will.
- At speed 1 or faster, backward or held, it waits and changes nothing. It doesn't change the sound, the length or the place.
- `get_project` shows frameBlend=true.

## Speed ramps

A ramp changes speed as the clip plays: normal into the jump, slow through the air, normal again on landing. It is keyframes on speed, on a video or audio clip that plays forward.

- Each keyframe's value is a speed from 0.1 to 16, and at counts frames from the clip's start, like any keyframe. Before the first keyframe and after the last, the speed holds.
- Each stretch is shaped by its ease, or by a curve whose y1 and y2 stay between 0 and 1. ease_in_out is the usual choice: the speed eases away from one value and settles into the next.
- While it has keyframes they take the place of speed, which is kept and waits. `get_project` prints kf.speed=… beside it.
- A ramp only plays forward: to reverse or hold the clip, clear its speed keyframes (send []) in the same patch that sets a speed of 0 or below.
- `frameBlend` on a ramp smooths only its slow stretches. The sound follows the ramp with its pitch kept.
- In the editor, the Speed section's Speed ramp presets make ramps for the person, set the clip's length to its footage and move what follows.

A ramp doesn't change the clip's length. The clip plays the footage under its speed curve, so in + duration × speed holds only for a clip with one speed. Work out what a ramp uses stretch by stretch. A stretch of L frames from speed a to speed b uses:

| ease | footage frames |
| --- | --- |
| linear or ease_in_out | L × (a + b) ÷ 2 |
| ease_in | L × (a + (b − a) ÷ 4) |
| ease_out | L × (a + 3 × (b − a) ÷ 4) |
| hold | L × a |

Before the first keyframe and after the last, each frame uses that keyframe's speed.

A BMX rider's 3-second jump (c5, starting at frame 240, 90 frames of footage from in 0, the whole file) at 30 fps. At normal speed until 20 frames in, it eases down to a quarter speed by frame 35, holds there to frame 75 while the rider is in the air, and eases back to normal by frame 90:

- frames 0 to 20 at speed 1: 20 frames of footage
- 20 to 35, from 1 to 0.25, ease_in_out: 15 × 1.25 ÷ 2 = 9.375
- 35 to 75 at 0.25: 40 × 0.25 = 10
- 75 to 90, from 0.25 to 1, ease_in_out: 9.375

That is 48.75 frames of footage by clip frame 90, out of 90. After frame 90 the clip plays at 1, so to show the rest it needs 90 − 48.75 = 41.25 more frames. Round down, or the clip runs past its footage: 41, so it is 131 frames long and ends at frame 371:

```json
[
  {"op":"update_clip","clipId":"c5","patch":{"frameBlend":true,"keyframes":{"speed":[{"at":20,"value":1,"ease":"ease_in_out"},{"at":35,"value":0.25},{"at":75,"value":0.25,"ease":"ease_in_out"},{"at":90,"value":1}]}}},
  {"op":"trim_clip","clipId":"c5","edge":"end","to":371}
]
```

The same sums say which frame of the file a clip frame shows: clip frame 35 shows footage frame 20 + 9.375 = 29.375 after in. Use that to put the slow stretch where the moment is, for example the take-off a second into the file.

To take a ramp off, send speed's keyframes as [] and set the one speed you want, then fix the length the same way as for one speed.

## Four changes on one small project

Each of these goes on its own on a project with videos c1 (frames 0 to 30) and c2 (30 to 60) on track v1, both from the first frame of their file. c2 at half speed, smoothed, made twice as long to keep its footage:

```json
[
  {"op":"update_clip","clipId":"c2","patch":{"speed":0.5,"frameBlend":true}},
  {"op":"trim_clip","clipId":"c2","edge":"end","to":90}
]
```

c2 played backward over the same 30 frames of its file, so in is now the latest of them:

```json
{"op":"update_clip","clipId":"c2","patch":{"speed":-1,"in":29}}
```

c1 held on its frame 12:

```json
{"op":"update_clip","clipId":"c1","patch":{"speed":0,"in":12}}
```

c2 easing down to half speed, made 40 frames long to keep its 30 frames of footage (40 × (1 + 0.5) ÷ 2 = 30):

```json
[
  {"op":"update_clip","clipId":"c2","patch":{"keyframes":{"speed":[{"at":0,"value":1,"ease":"ease_in_out"},{"at":40,"value":0.5}]}}},
  {"op":"trim_clip","clipId":"c2","edge":"end","to":70}
]
```

## Speed and the rest of the edit

- Captions follow a clip's speed and ramp. Fast speech captioned at speed 2 flashes by, so keep talking clips near 1.
- Keyframes on other properties count clip frames, not footage, so a slow push on a slowed clip still runs over the clip's own length.
- Music doesn't change speed with the picture. To land a slowed moment on a beat, set the clip's length to the beat and work out the speed from the footage.
- A slow-motion moment reads best with sound under it: the music, or a riser into it and a hit on the landing (topic "sound-design").

When you're done, read the project with `get_project`: each clip's speed=, kf.speed= and frameBlend=true, and its in=. Check that no clip asks for footage past its file's end (a trim that would is refused), and that later clips moved where they needed to. Then tell the person, for example: "The jump at 0:08 now slows to a quarter speed in the air and is smoothed; the clip is a little longer, so the next shot starts at 0:12." People can undo any change from the editor's Activity list.

## Common mistakes

- Setting speed 0.5 and expecting the clip to get longer. It doesn't: it shows half the footage. Lengthen it too.
- Speeding a clip up before trimming it, which asks for footage the file doesn't have and is refused.
- Saying smooth slow motion "adds frames" or "interpolates". It blends the frames there are.
- frameBlend on a clip at full speed, backward or held, where it does nothing.
- Speed keyframes on a clip that plays backward, or a negative speed sent while speed keyframes are still on.
- Working out a ramp's footage as in + duration × speed. Sum it stretch by stretch.
- Rounding a ramp's footage up, so the clip runs one frame past its file.
- Slow motion on every clip, so nothing stands out.
