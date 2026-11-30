# Transitions and motion

Read this when you are about to add a transition, a zoom or punch-in, motion blur, a tilt, a camera move or animated text, or when someone asks you to make an edit feel more dynamic.

## The short version

- Cut by default. A hard cut is the right join for almost every pair of clips, and most good Shorts have no more than one transition.
- Add a transition only when it means something: time passed, the place changed, the video starts or ends, or the mood turns.
- Keep them short. At 30 fps that is 6 to 15 frames for most kinds, and up to 30 for a slow crossfade or a last fade to black. Scale to the project's fps.
- Follow the space's style. Call `get_editing_guide` with the space first. If its transitions say "cuts", add none unless you're asked.
- At a cut, a crossfade, wipe, iris, blur, push, spin or custom one on the next clip goes from one picture to the other when that clip is a video or image. Anywhere else, and on a nest, shape or light, it brings the clip in over what is under it.
- Move the picture instead of joining clips: a 1.1 to 1.2 punch-in on a talking head, or a slow push from 1.04 to 1.12 on a photo, with scale keyframes. Give a fast move a `motionBlur` of 0.5 so it smears like a camera's.
- Depth is for a few big moments: a tilt lays a title on a floor, and a camera moves layers by their depth for parallax.
- One effect at a time. Never put a zoom transition, a scale keyframe and a popping title on the same second.
- Afterwards, read `get_project` and check each clip's in=, out=, anim-in=, anim-out= and kf. marks, and look at the contact sheet if the editor is open. Then tell the person what you added and where.

## Start from cuts

A cut doesn't draw attention to itself. Viewers have watched cuts their whole lives and read them without effort. A transition makes them notice the edit. In a 30-second Short, a 15-frame transition is half a second where neither shot is fully on screen, every time you use one.

A transition is worth adding when it tells the viewer something:

- **Time passed.** The bakery's 5 a.m. dough prep, then the doors opening at 7. Use a dip or a slow crossfade.
- **The place or section changed.** A study channel moves from "the problem" to "the method." One dip or one wipe marks the new chapter.
- **The video starts or ends.** Long-form videos can fade in from black for 10 to 15 frames and fade out for 20 to 30. A Short should not fade in: frame 0 has to show the hook already (see the hooks topic).
- **The mood is slow.** A band's tour diary set to a quiet song can take crossfades of 15 to 20 frames between shots.
- **A reveal.** The bike shop's rusty frame, then the restored one. One whip or one wipe, used once.

A plain cut is better between shots of the same scene, inside a talking-head video (use a punch-in instead), in a fast list or recap, and on a cut that already lands on a music beat.

**The space's style.** When you call `get_editing_guide` with the space, the "## This space's style" section may have a Transitions line ("cuts", "few" or "lots") and a line of transition kinds they use (the transitionKinds field). Past projects in the style also list the transitions they used.

- "cuts": straight cuts. Without asking, the most you add is a fade out at the very end of a long video.
- "few": mostly cuts. One to three in a video, only at real changes of time, place or section, and only kinds from transitionKinds.
- "lots": they asked for a transition between most shots, so do that, with kinds from transitionKinds. Keep each one short, 6 to 10 frames at 30 fps, so the pace holds.
- No style saved: treat it as "few".

If someone asks for "some transitions" and doesn't say where, find the two or three real changes in the video and use one kind for all of them. Then tell them which cuts you left as cuts, and why.

## The kinds

| kind | What it does in EasyEdit | Good for | Frames at 30 fps |
| --- | --- | --- | --- |
| "fade" | The clip fades in from, or out to, whatever is under it. On the bottom track that is black. | The start and end of a video | in 10–15, out 20–30 |
| "crossfade" | In only. At a cut, the clip blends in over the clip before it. | Time passing, slow montages, photo slideshows | 10–20, up to 30 for slow music |
| "dip" | Going out, the frame fills with one color. Coming in, the color clears. Use them as a pair. | A clear break: a new day, a new chapter | 6–10 on each side |
| "flash" | A dip that adds its color as light, white when left out. Use a pair. | A camera flash, a hard hit in a trailer | 3–6 on each side |
| "slide" | The clip travels a whole frame in from one side, or out to one side. | Lists, screen recordings, a playful "next" | 10–15 |
| "push" | In only. The clip slides in a whole frame. At a cut, the clip before it slides out the same way. | A fast "next" in a list or a recap | 8–12 |
| "wipe" | A straight edge crosses the whole frame the way of direction. At a cut it uncovers the next clip over the last. | Before and after, a clean change of place | 10–15 |
| "iris" | A circle opens from the frame's middle; as a way out, it closes. | A playful reveal, an old-film ending | 12–20 |
| "zoom" | Coming in, the clip shrinks from 1.25 times its size to its own while fading in. Going out, it grows to 1.25 while fading out. | An energetic arrival; a picture or arrow popping in | 8–12 |
| "spin" | Half a turn from half size, fading. direction "left" turns it anticlockwise. At a cut, it turns in over the clip before. | A logo or a sticker arriving | 10–15 |
| "blur" | A fade through a blur. At a cut, the clip before blurs out as this one sharpens in. | A memory, a dream, a softer change of scene | 10–20 |
| "whip" | A fast move across a whole frame, motion-blurred along the way it moves: most blurred at its fastest, sharp once it stops. A shorter whip is faster and blurs more. | Reveals and big beats in a fast edit | 6–8 on each side |
| "custom" | Travels from a state you set (from) to rest, or from rest to it. At a cut, it travels in over the clip before. | A move none of the others make | 8–15 |

The frame counts above are at 30 fps. The first line of `get_project` gives the project's fps, and frames = seconds × fps. So 10 frames at 30 fps is 20 at 60 fps and 8 at 24 or 25 fps.

A few things to know:

- frames runs from 1 to 600. If a clip's way in and way out add up to more than the clip's length, EasyEdit squeezes them to fit. A 20-frame clip can't hold two 15-frame transitions.
- direction (slide, whip, wipe and push) is the way the clip moves: "left" enters from the right, moving left. For a pair, give the outgoing clip's transitionOut and the incoming clip's transitionIn the same direction, so the motion carries through the cut.
- A wipe and an iris take softness, 0 for a hard edge to 1, 0.15 when left out. No other kind takes it. In the soft band the two shots are mixed as in a crossfade, so a soft wipe is a moving dissolve: the band is softness × the frame's width on a sideways wipe, and softness × half the frame's diagonal on an iris. Where people are on screen, keep softness at 0.15 or lower, or a face floats over the other shot; a wipe at 0.2 and an iris at 0.3 both ghosted faces in one trailer.
- A dip's and a flash's color is hex. A dip defaults to black, "#000000"; white feels lighter and suits a bakery or a wedding. A brand color only works when it's dark or calm.
- Video, image, nest, shape and light clips take transitions. Shapes and lights take every kind except crossfade and push. Text uses animationIn and animationOut instead (see below). Audio clips and cameras take none.
- Transitions only change the picture. The sound still cuts at the clip's edge. To soften it, set fadeIn and fadeOut on the clip's sound, in frames.

## At a cut: from one clip to the next

A crossfade, a wipe, an iris, a blur, a push, a spin and a custom one can go from one picture to the other. That happens at a cut: the incoming clip is a video or image, it starts on the exact frame the outgoing one ends, on the same track, and the transition is its transitionIn.

- The outgoing clip (a video, image, or nest trimmed at its end) keeps playing under the new one for the length of the transition, past its own end. Under a crossfade, a wipe, an iris, a spin and a custom one it plays whole, under a blur it blurs out, and under a push it slides out. So it needs that much footage left after its out point. If its file runs out, its last frame holds under the change, which shows on moving footage. Trim it back a little to make room.
- At a cut these own it, so EasyEdit ignores the outgoing clip's own transitionOut. Don't add one.
- With a gap of even one frame, the clips on different tracks, or a nest, shape or light coming in, they bring the clip in over whatever is under it, as a fade does (black on the bottom track), and a push is a slide in. A text's animationIn always comes in that way.
- A title meant for the incoming shot starts on the frame the transition ends, the cut plus its frames, not during it. Started while a wipe or an iris is still running, it lies over the outgoing shot.
- A push between two videos or images smears both by itself, as one picture, when neither is tilted and the two share one opacity and blend. It needs no motionBlur, and it needs a whoosh under it (topic "sound-design").

## Setting them in EasyEdit

Every transition goes through `update_clip` in `edit_timeline`, as transitionIn or transitionOut, with the expected_version from your last `get_project`. Send the whole transition each time. Setting one to null removes it.

A study channel's 8-minute video fades in at the start and out at the end. The music fades out too, so it doesn't stop dead. Here c1 is the first clip, c9 the last, and m1 the music on the audio track:

```json
[
  {"op":"update_clip","clipId":"c1","patch":{"transitionIn":{"kind":"fade","frames":12}}},
  {"op":"update_clip","clipId":"c9","patch":{"transitionOut":{"kind":"fade","frames":24},"fadeOut":24}},
  {"op":"update_clip","clipId":"m1","patch":{"fadeOut":45}}
]
```

A soccer club's tournament recap goes from Saturday to Sunday with a crossfade. c5 starts on the exact frame c4 ends, on the same track:

```json
{"op":"update_clip","clipId":"c5","patch":{"transitionIn":{"kind":"crossfade","frames":18}}}
```

A bakery's prep clip (c3) dips to white, and the opening clip (c4) comes back out of it, for about half a second in total:

```json
[
  {"op":"update_clip","clipId":"c3","patch":{"transitionOut":{"kind":"dip","frames":8,"color":"#ffffff"}}},
  {"op":"update_clip","clipId":"c4","patch":{"transitionIn":{"kind":"dip","frames":8,"color":"#ffffff"}}}
]
```

The bike shop shows its rusty frame (c6), then the restored one (c7). A whip pair moves the same way. A wipe at the cut is the calmer choice: the restored frame is uncovered over the rusty one by a soft edge travelling left:

```json
[
  {"op":"update_clip","clipId":"c6","patch":{"transitionOut":{"kind":"whip","frames":7,"direction":"left"}}},
  {"op":"update_clip","clipId":"c7","patch":{"transitionIn":{"kind":"whip","frames":7,"direction":"left"}}}
]
```

```json
{"op":"update_clip","clipId":"c7","patch":{"transitionIn":{"kind":"wipe","frames":12,"direction":"left","softness":0.1}}}
```

A student council's "three events this week" list pushes each card in as the last one leaves:

```json
{"op":"update_clip","clipId":"c12","patch":{"transitionIn":{"kind":"push","frames":10,"direction":"left"}}}
```

When you split a clip, `split_clip` takes the way out off the left piece and the way in off the right piece, because the split point is no longer an edge. That includes the sound's fadeOut and fadeIn. After a split, check that the transitions are still where you meant them.

## Ease, curves and custom transitions

Every transition can take ease ("linear", "ease_in", "ease_out", "ease_in_out" or "hold") or curve, four numbers [x1, y1, x2, y2] that shape the travel by hand, as a keyframe's do. A curve wins over ease. Left out, slide, spin and custom slow into rest, whip, wipe, iris and push ease in and out, and the others run evenly. A y above 1 overshoots and settles, which gives a zoom a small bounce:

```json
{"op":"update_clip","clipId":"c2","patch":{"transitionIn":{"kind":"zoom","frames":10,"curve":[0.3,0,0.2,1.3]}}}
```

A custom transition travels between the clip at rest and a state of its own, from: x and y in frame widths and heights (-2 to 2), scale (0 to 8), rotation (-720 to 720 degrees), opacity (0 to 1) and blur (0 to 200 px). A part left out is as at rest. A cooking creator's plated dish drifts in from a little right of its place, larger, see-through and blurred, and settles in 12 frames:

```json
{"op":"update_clip","clipId":"c8","patch":{"transitionIn":{"kind":"custom","frames":12,"from":{"x":0.1,"scale":1.3,"opacity":0,"blur":24},"ease":"ease_out"}}}
```

Keep a custom one close to the clip's own place and size. A clip that flies across the frame and spins twice is a gimmick, not a join.

## Punch-ins and slow zooms

Movement inside a clip often gives people what they wanted from a transition, without the wait. Frame numbers in these examples are at 30 fps.

First, how scale works on a full-frame clip (fit "cover"). Scale 1 fills the frame, and anything above 1 crops in. Keep full-frame video at scale 1 or more, or black edges show. If you move x or y away from 0.5 on a zoomed clip, keep the shift within (scale − 1) ÷ 2. At scale 1.2, x and y can each run from 0.4 to 0.6. Footage that isn't the frame's shape has more room along its long side.

**Punch-in.** On a talking head, cut in to 1.15 or 1.2 on a key line, then back to 1 at the next sentence. It hides jump cuts and adds energy without a transition. Use one every 5 to 8 seconds, not on every cut. Past about 1.3, phone footage starts to look soft.

If there is already a cut there (or you just made one with `split_clip`), set the second piece's transform. transform merges, so only scale and y change. Moving y down to 0.54 keeps a face in the top third of the frame in view:

```json
{"op":"update_clip","clipId":"c5","patch":{"transform":{"scale":1.18,"y":0.54}}}
```

A piece you split off c5 later copies its 1.18, so set the next sentence's piece back to scale 1 and y 0.5.

Inside one long take, use "hold" keyframes instead, so the jump lands on a frame you choose without splitting. A cooking creator says "and this is the secret" 3.2 seconds into the clip (frame 96). The picture jumps to 1.15 there and goes back to 1 at 6 seconds (frame 180):

```json
{"op":"update_clip","clipId":"c2","patch":{"keyframes":{"scale":[{"at":0,"value":1,"ease":"hold"},{"at":96,"value":1.15,"ease":"hold"},{"at":180,"value":1}]}}}
```

**Slow push.** A gentle scale change across the whole clip keeps a photo from feeling frozen. Here is a 4-second photo (120 frames) that drifts a little to the left as it pushes in:

```json
{"op":"update_clip","clipId":"c3","patch":{"keyframes":{"scale":[{"at":0,"value":1.04},{"at":119,"value":1.12}],"x":[{"at":0,"value":0.51},{"at":119,"value":0.49}]}}}
```

Change scale by 0.05 to 0.1 over 3 to 5 seconds. Much more than that looks like an effect, not a camera. Alternate pushing in and pulling out from photo to photo, so a slideshow doesn't keep diving forward. Linear is right for a slow push. Use "ease_in_out" when the clip should feel settled at both ends.

**Snap zoom.** A band's drummer hits the crash 1.5 seconds into a clip (frame 45). The picture snaps to 1.12 in 6 frames and stays there, smeared as it moves:

```json
{"op":"update_clip","clipId":"c8","patch":{"motionBlur":0.5,"keyframes":{"scale":[{"at":45,"value":1,"ease":"ease_out"},{"at":51,"value":1.12}]}}}
```

How keyframes behave:

- at counts frames from the clip's start, so the last frame is the clip's duration − 1. Before the first keyframe and after the last, the value holds.
- When a property has keyframes, they replace that property's transform value.
- keyframes merge per property. Sending scale leaves x alone, and an empty list, [], removes scale's keyframes.
- To change one keyframe, send that property's whole list again. `get_project` shows the list as kf.scale=0:1.04,119:1.12, with the ease after any keyframe that isn't linear, as in 45:1~ease_out.
- ease is "linear" (the default), "ease_in", "ease_out", "ease_in_out" or "hold", and it shapes the travel from its keyframe to the next, so put it on the first of the two: on the last keyframe it does nothing. curve [x1, y1, x2, y2] shapes it by hand instead.
- A split keeps both pieces on the same curve, so a push carries on across the cut.

A push in shaped by hand runs past its size and settles back, as a curve's y above 1 does:

```json
{"op":"update_clip","clipId":"c3","patch":{"keyframes":{"scale":[{"at":0,"value":1,"curve":[0.3,0,0.2,1.4]},{"at":20,"value":1.2}]}}}
```

## Motion blur

`motionBlur` (0 to 1) on a video, image, text, shape or nest smears it along its way while keyframes or a transition move, size or turn it. It is the share of a frame the shutter is open: 0.5 is what most cameras film with, and is the one to use. However fast the move, it reads as one streak. A clip that stands still is never blurred and costs nothing, a "hold" stays a jump, and a whip keeps its own smear.

A push, and a custom way in or out whose from has x or y, smear a video, image, shape or nest by themselves while they run, as a `motionBlur` of 0.5 would (a higher one of the clip's own wins). At a cut, a push smears its two shots together as one picture when both are videos or images, neither tilted, at one opacity and blend; any other pair it pushes is sharp unless a clip's own `motionBlur` asks. For a sharp change, use a slide, or ease "hold" for a jump.

Use it on fast moves: a snap zoom, a title that flies in, a photo slid across in a few frames. A slow push gains nothing from it. Text with a lot of motion blur is hard to read while it moves, so let a title come to rest before it has to be read.

## Depth: tilt and the camera

These are for one or two moments in a video, like a trailer's title or an opening shot. A tilt is drawn on the graphics card, and an export in a browser without one stops with a message about effects. A camera needs none.

**Tilt.** `tilt` turns a video, image, text, shape or nest in depth, like a card seen in perspective. It is sent whole: x leans it back (positive takes its top away, like a floor), y turns it (positive takes its right side away), each -80 to 80 degrees, and perspective is how far the eye is, 0.2 to 5 frame heights (1.2 when left out). null is flat. A title laid on a floor reads best low in the frame (y about 0.7) leaned back 55 to 70:

```json
{"op":"update_clip","clipId":"t4","patch":{"tilt":{"x":60,"y":0},"transform":{"y":0.7}}}
```

Keyframes tiltX and tiltY animate the turns. A title that swings in like a door takes half a second:

```json
{"op":"update_clip","clipId":"t4","patch":{"keyframes":{"tiltY":[{"at":0,"value":-80,"ease":"ease_out"},{"at":15,"value":0}]}}}
```

The box round a tilted clip in the editor stays flat, so tell the person it is drawn turned.

**The camera.** A camera is a clip with no picture that moves every clip on the tracks under it, each by its `depth`. It goes on a video or overlay track that comes after the tracks it moves, for as long as the move lasts. Its transform is the move: x and y the point it looks at (0.5, 0.5 the frame's middle; 0.6 looks right of it, so the picture slides left), scale the zoom (1.15 a push in) and rotation its roll. Keyframes take those four only. Captions, adjustment layers and dips are never moved.

`depth` on a video, image, text, shape, nest or light is how far the camera moves it: 1 (when left out) moves with the camera, 0 stays put, 2 moves twice as far and zooms by the zoom squared. Far things move less, near things more, and that difference is the parallax.

A band's poster in 16:9, 30 fps: a sky photo (c1) on v1, the band cut out (c2) on o1, smoke (c3) on o2, and the title on t1. `get_project` lists the tracks in that order, v1, o1, o2, t1 and a1, counting from 0, so the camera's track goes at index 3: after the pictures and before the title, which then stays still. First the track; its id comes back in the answer (o3 here):

```json
{"op":"add_track","track":{"kind":"overlay","name":"Camera"},"index":3}
```

Then a 4-second push in that drifts a little right, and the depths: the sky far, the smoke near:

```json
[
  {"op":"add_clip","trackId":"o3","clip":{"type":"camera","start":0,"duration":120,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"},"keyframes":{"scale":[{"at":0,"value":1,"ease":"ease_in_out"},{"at":119,"value":1.15}],"x":[{"at":0,"value":0.5},{"at":119,"value":0.53}]}}},
  {"op":"update_clip","clipId":"c1","patch":{"depth":0.5}},
  {"op":"update_clip","clipId":"c3","patch":{"depth":1.5}}
]
```

- Footage set to cover shows its edges once the camera pans or pulls back. Scale it up a little, or keep the move small.
- To keep a title still, give it depth 0, or put the camera's track before the text track, as here.
- shake gives a hand-held feel: `{"amount":0.3,"speed":1}`, amount 0 to 1 and speed 0.25 to 4. Keep it small, and only where a hand-held camera makes sense. null holds it steady.
- A camera takes no transitions. To start or end the move softly, ease its keyframes.
- A camera may end on a cut. Under a crossfade, wipe or any kind that goes from the clip before, the outgoing shot keeps the framing the camera gave it on its last frame, and under a push the two shots stay edge to edge.

## Every motion on one project

On a project with videos c1 and c2 on track v1 (c2 starting where c1 ends) and a text x1 on track t1, one after another: a custom way in on c1, a wipe at the cut into c2, the text sliding in with motion blur, the text laid back like a floor, the text swinging in like a door, a camera track in front of the video and the text, a slow push in that drifts right, and the text kept still under it:

```json
[
  {"op":"update_clip","clipId":"c1","patch":{"transitionIn":{"kind":"custom","frames":12,"from":{"x":0.25,"scale":1.4,"rotation":-8,"opacity":0,"blur":30}}}},
  {"op":"update_clip","clipId":"c2","patch":{"transitionIn":{"kind":"wipe","frames":15,"direction":"right"}}},
  {"op":"update_clip","clipId":"x1","patch":{"motionBlur":0.5,"keyframes":{"x":[{"at":0,"value":-0.3,"ease":"ease_out"},{"at":12,"value":0.5}]}}},
  {"op":"update_clip","clipId":"x1","patch":{"tilt":{"x":65,"y":0}}},
  {"op":"update_clip","clipId":"x1","patch":{"keyframes":{"tiltY":[{"at":0,"value":-80,"ease":"ease_out"},{"at":15,"value":0}]}}},
  {"op":"add_track","track":{"id":"cam","kind":"overlay","name":"Camera"},"index":2},
  {"op":"add_clip","trackId":"cam","clip":{"id":"push","type":"camera","start":0,"duration":60,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"},"keyframes":{"scale":[{"at":0,"value":1,"ease":"ease_in_out"},{"at":60,"value":1.3}],"x":[{"at":0,"value":0.5},{"at":60,"value":0.56}]}}},
  {"op":"update_clip","clipId":"x1","patch":{"depth":0}}
]
```

## Text that moves

`add_text` makes still text. To animate it, use `update_clip` afterwards with animationIn, animationOut or emphasis. Each one is replaced whole, and null removes it.

- animationIn presets: "fade", "pop", "slide_up", "slide_down", "slide_left", "slide_right", "typewriter", "scale_punch" and "custom". animationOut has the same except "typewriter" and "scale_punch". A slide moves about 8% of the frame; "slide_up" rises into place. "scale_punch" starts at 1.4 times its size and settles, so save it for one word or one number.
- At 30 fps, good lengths are: fade 6 to 10 frames, pop 8 to 12, slides 8 to 12, scale_punch 6 to 10, and 6 to 8 for any way out. For typewriter, allow about 1.5 frames a character.
- A way in or out can move the text line by line, word by word or letter by letter (by, stagger and order), and custom moves it from a state you set. The on-screen-text topic shows how, with a designed title built step by step.
- emphasis runs for the whole clip: "shake" jitters and "pulse" grows and shrinks by 5%, once every 0.8 seconds. amount scales how far it moves and speed how fast, both 1 when left out, so {"preset":"pulse","amount":0.5} is half as big. It's a rare accent: most videos need none.

A student council video uses pop for a section title and slide_up for the two event labels, with a quick fade out on the labels:

```json
[
  {"op":"update_clip","clipId":"c20","patch":{"animationIn":{"preset":"pop","frames":9}}},
  {"op":"update_clip","clipId":"c21","patch":{"animationIn":{"preset":"slide_up","frames":10},"animationOut":{"preset":"fade","frames":6}}},
  {"op":"update_clip","clipId":"c22","patch":{"animationIn":{"preset":"slide_up","frames":10},"animationOut":{"preset":"fade","frames":6}}}
]
```

Keep text motion calm and consistent:

- Give each role one entrance and reuse it: every title pops, every label slides up. A mix of presets looks random.
- The first text, at frame 0, should look finished on that frame. fade, pop, the slides, typewriter and a build all start see-through or partly drawn. Leave it with no animationIn, or use a short scale_punch, which is drawn in full from its first frame (see the hooks topic).
- A way out is optional. A hard out keeps the pace, and if the next text appears in the same spot right away, skip the way out.
- Captions are styled with the `set_caption_style` op, not with these presets. Its "karaoke" and "word" looks already change word by word, so don't put moving text right on top of them.

## One effect at a time

In EasyEdit, effects on the same clip multiply. A zoom transition scales on top of the clip's scale keyframes, a camera's zoom on top of both, and a text pop scales on top of the text's own keyframes. When two motions run in the same frames, they fight, and the viewer sees jitter instead of style.

Stick to these limits:

- One motion per clip at any moment: a push, a punch-in or a transition, never two in the same frames. If a clip has a slow push, join it with a cut or a crossfade, not a zoom.
- One join per cut: a crossfade, a wipe, a dip pair or a whip pair. A fade out on one clip plus a fade in on the next makes a fade through black. That's fine when you mean it, but don't build it by accident.
- Text gets one entrance and at most one way out. Add emphasis only to text that comes in plainly, with a fade or no animation.
- Don't move the picture and the text together. If the picture punches in, let the text land with a hard cut or a fade.
- A rough budget for a 30-second Short: zero to two transitions (more only when the style says "lots"), punch-ins on at most a third of the talking clips, one style of text entrance, at most one tilt or camera move, and usually no emphasis.

Before you hand it back, read the project with `get_project`. Each clip's line lists its effects, such as in=crossfade 0.60s, out=dip-#ffffff 0.27s, anim-in=pop 0.30s, motionBlur=0.5, tilt={...}, depth=0.5 and kf.scale=0:1.04,119:1.12. (A media clip's first in=, right after asset=, is where its footage starts, not a transition.) Look for any clip with two motions at once, and remove the extra with null, or [] for keyframes. If the editor is open, look at the contact sheet too. Then say plainly what you did, for example: "I added a white dip between the prep and the opening, 8 frames on each side, and a slow push on the three photos. Every other join is still a hard cut." People can undo any change from the editor's Activity list.

## Common mistakes

- A transition on every cut when the style doesn't ask for it. It slows the video down and makes it look like a template. Start from cuts.
- Fading a Short in from black, or animating its first text in. Frame 0 should show the hook, and a 15-frame fade hides it for half a second.
- A slide-in with nothing under it, so black shows behind the moving shot. Use a push at the cut, or put the incoming shot on an overlay track over the end of the last one.
- A crossfade, wipe or push across a gap, between two tracks or into a nest. The incoming clip has to be a video or image and start on the exact frame the outgoing one ends, on the same track, or it comes in over whatever is under it.
- A soft wipe or iris over faces, which ghost over the other shot, or a title that fades in before the transition has ended.
- A motionBlur put on a push's shots to make it smear. It smears them by itself, and a higher motionBlur only makes the smear heavier.
- Transitions longer than 20 frames in a fast edit, or a way in and way out longer than the clip itself, which EasyEdit then squeezes.
- Full-frame video zoomed below scale 1, or a zoomed clip moved more than (scale − 1) ÷ 2, so black edges show. A camera that pulls back or pans shows them too.
- Forgetting the sound: a fade to black while the music plays on at full volume. Set fadeOut on the clip and on the music too.
- A zoom transition, a scale push and a popping title all on the same second.
- A camera's track put after the text by accident, so every title floats with the move. Put the camera before the text track, or give the titles depth 0.
- Four different text presets in one video. Pick one per role and reuse it.
