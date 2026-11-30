# Light and effects

Read this when you add a lens flare, a light leak, rays, dust, sparks, embers, snow or bokeh, make a picture glow or bloom, or use a directional or zoom blur.

## The short version

- Lights and glows are finishing touches. A video takes one or two, at the moments that matter: a title, a reveal, the change of mood. Most shots get none.
- An end card takes one or two light effects, with one beat: a flare or a shine, not both. A glow, a flare with its rings and a shine on one title fight over the same letters.
- A light is a clip that draws light by itself, with no file: `add_clip` of type "light" on an overlay track after the footage's tracks and before the text. Give it blend "screen".
- Pick the kind from what is in the shot: a flare where the sun or a lamp is, a leak over a warm memory, rays through a window, dust in a quiet room, embers near a fire, snow in winter, bokeh for a soft night or a product, sparks on a hit.
- Keep it under the picture: opacity 0.5 to 0.9, and a fade in and out of 10 to 15 frames at 30 fps.
- Glow lays a picture's bright parts back over it as light. Send `glowThreshold` with it: about 0.7 blooms only the highlights, 0 hazes everything. Keep glow under about 0.7.
- A zoom blur keyed from 0.6 to 0 over 10 frames punches a cut in. A directional blur smears along a line.
- Glow, the zoom blur and the directional blur are drawn on the graphics card. Lights are not.
- Look at the contact sheet after a change, if the editor is open. Its frames are small, so faint dust or snow may not show; go by the numbers too.

## The eight lights

| light | what it draws | density 0 to 1 | at angle 0 | starts in | good for | start with |
| --- | --- | --- | --- | --- | --- | --- |
| "flare" | a small hot core, a soft glare, a streak and rings of many sizes and tints on a line through the frame's middle, one with a faint rainbow edge | up to 12 rings | its streak lies flat | #ffe2b8 and #7fb4ff | a sunlit shot, a title reveal | source near x 0.28, y 0.3; key x to sweep it |
| "leak" | two to four large warm patches drifting in from an edge | 2 to 4 patches | it comes in over the left edge, travelling right | #ff7a2f and #ffc46b | a cut between warm memories, an opening | 30 to 45 frames over a cut, opacity 0.7 |
| "rays" | a fan of soft beams from its source that shimmer slowly | 3 to 15 beams | they point down | #fff0cc | sky, a window, trees | source on the bright spot |
| "dust" | small motes with a hot heart drifting at several depths, of varied brightness, now and then catching the light, a few near enough to blur | up to 320 motes | they drift right | #fff4dc | a workshop, a kitchen, an old room | density 0.3 to 0.5, opacity 0.6 |
| "sparks" | quick bright streaks thrown up from the bottom of their field, that fly, fall and die | up to 200 sparks | they are thrown upward, and always fall down | #ffd27a and #ff5a1f | a hit, welding, a celebration | one to two seconds on the moment |
| "embers" | slow glows that rise from the bottom of their field, flicker, sway and burn out | up to 300 embers | they rise | #ff7a2a and #ffb347 | a fire, a dramatic title | density 0.4, opacity 0.8 |
| "snow" | flakes falling at several depths | up to 600 flakes | they fall straight down; a positive angle blows them to the left | #ffffff | winter | density 0.5 |
| "bokeh" | large soft discs that drift and breathe | up to 48 discs | they drift right | #ffd9a8 and #a8d0ff | a dreamy shot, a product, a city at night | size 1 to 1.5, opacity 0.6 |

Start from the kind's own colors, the ones it starts in, unless the person wants a tint. Its fields:

| field | range | when left out | what it does |
| --- | --- | --- | --- |
| light | one of the eight | needed | the kind |
| seed | 0 to 999999 | needed | a whole number: another seed is another scatter of the same light |
| color | a hex color | needed | its tint |
| color2 | a hex color, or null | null | a second tint |
| size | 0.1 to 4 | 1 | a flare's glare or a mote's size |
| density | 0 to 1 | 0.5 | how many: motes, a flare's rings, a leak's patches, rays |
| speed | 0 to 4 | 1 | how fast it lives; 0 holds it still |
| angle | -180 to 180 | 0 | degrees clockwise from the kind's own way: a leak at 180 comes in over the right edge |
| in | whole frames | 0 | how far into its own motion it starts |

- transform x and y is a flare's or rays' source, and the middle of the field for the others. scale, rotation and opacity work as on any clip, and so do keyframes on those five.
- A field is a box the size of the frame, centred on the clip's x and y and scaled by its scale, motes and all: at scale 0.25 it is a quarter of the frame wide and a quarter high, and each mote is drawn at a quarter of its size. Embers and sparks spread across its whole width and start in about its lowest fifth: in a 16:9 frame at size 1, between y + 0.3 × scale and y + 0.55 × scale of the frame's height. So at y 0.5 and scale 1 they come up from the bottom of the frame, and at y 0.3 they start between about 60% and 85% of the way down.
- To put embers or sparks on a fire rather than over the whole frame, set x to the fire's middle, scale to the fire's width as a share of the frame's width, and y to the flames minus about 0.4 × scale. Every mote then crowds into the smaller box, each one smaller, so lower density and raise size.
- Lights take transitions except crossfade and push. A fade in and out is almost always right.
- At a cut where the next video or image comes in with a crossfade, wipe, iris, blur, push, spin or custom transition, the shot before plays on under it for the transition's frames. A light over that shot that ends on the cut switches off while the shot still shows. Run the light on to the transition's end and give it a fade out of the same frames, so it leaves with the shot.
- Changing light alone changes only the kind. Send the new kind's colors with it, and the source's place for a flare or rays.

## Placing a light

In a project whose tracks are v1, t1 and a1, a track for lights goes at index 1: after the footage, before the text:

```json
{"op":"add_track","track":{"id":"lights","kind":"overlay","name":"Lights"},"index":1}
```

Little Oven Bakery's window shot starts at frame 120 and the title lands on it at frame 150, at 30 fps. A flare sweeps across the glass for two seconds while the title holds, fading in and out:

```json
{"op":"add_clip","trackId":"lights","clip":{"id":"flare1","type":"light","light":"flare","seed":7,"color":"#ffe2b8","color2":"#7fb4ff","start":150,"duration":60,"blend":"screen","transform":{"x":0.3,"y":0.3,"scale":1,"rotation":0,"opacity":0.8,"fit":"cover"},"keyframes":{"x":[{"at":0,"value":0.25,"ease":"ease_in_out"},{"at":59,"value":0.6}]},"transitionIn":{"kind":"fade","frames":12},"transitionOut":{"kind":"fade","frames":12}}}
```

A flare whose source sits exactly in the frame's middle stacks its rings on itself and looks flat. Keep the source off the middle, near where the light would really come from. With a contact sheet you can see where the window or the sun is; without one, ask.

The bakery's summer recap cuts from the morning bake to the shop at frame 300. A warm leak comes in over the right edge across the cut, a little larger and quicker than it starts:

```json
{"op":"add_clip","trackId":"lights","clip":{"id":"leak1","type":"light","light":"leak","seed":21,"color":"#ff7a2f","color2":"#ffc46b","angle":180,"size":1.2,"speed":1.5,"start":285,"duration":30,"blend":"screen","transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":0.7,"fit":"cover"},"transitionIn":{"kind":"fade","frames":10},"transitionOut":{"kind":"fade","frames":10}}}
```

A bike shop's workshop scene runs from frame 0 to 180. Slow dust in the air makes it feel lived in. A field light covers the whole frame, so it needs no place:

```json
{"op":"add_clip","trackId":"lights","clip":{"id":"dust1","type":"light","light":"dust","seed":4,"color":"#fff4dc","density":0.35,"speed":0.6,"start":0,"duration":180,"blend":"screen","transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":0.6,"fit":"cover"}}}
```

To make the dust embers for a later fire scene, send the kind with its own colors:

```json
{"op":"update_clip","clipId":"dust1","patch":{"light":"embers","color":"#ff7a2a","color2":"#ffb347"}}
```

A light under a camera moves with it by its depth (see topic "transitions-and-motion"). A light draws at most 600 motes, so a density of 1 on snow is already a blizzard.

With a look on a Color track too (topic "color-and-looks"), the order of the two tracks decides whether the look colors the light, since an adjustment layer changes only the tracks before its own. Put the lights' track right after the Color track to keep a light in its own colors; before it, the look tints the light with the footage. A camera moves every track before its own, lights included, and never an adjustment layer. So with all of them the tracks run: footage, Color, Lights, Camera, then the text (in a new project, Lights at index 2 and Camera at 3).

## Glow and bloom

adjust.glow (0 to 1) on a video, an image, a nest or an adjustment layer blurs the picture's bright parts and lays them back over it as light. Two numbers shape it, and alone they change nothing:

- glowThreshold (0 to 1) is how bright a part must be to glow. Send it every time with glow: about 0.7 blooms only the highlights (street lights, the sun on water, a white shirt in the sun), and 0 makes the whole picture glow as a soft haze.
- glowSpread (0 to 1) is how far the light reaches: 1.5% of the frame's shorter side at 0, 8% at 1.
- On footage the threshold catches the brightest small things first: a guitar's shine, chrome, a white shoe. In one trailer a glow at threshold 0.55 bloomed a guitar into a white patch that pulled the eye off the faces. Raise glowThreshold until it stops, or put the glow on an adjustment layer over the shot with a mask that leaves out that part and the reach of its bloom (invert true, topic "color-and-looks").

A night street (c4) with its lamps blooming:

```json
{"op":"update_clip","clipId":"c4","patch":{"adjust":{"glow":0.5,"glowSpread":0.6,"glowThreshold":0.7}}}
```

- A glow over the whole video belongs on the adjustment layer that holds its look (see topic "color-and-looks"), once, not on every clip.
- Keep glow at 0.2 to 0.7. At 1 it lays on twice the light it gathers, which looks hot.
- A film look can set a glow of its own (Warm film and Golden hour do). Read the clip's adjust before you add one.
- Text and shapes take no adjust. For a glowing title, use the text's own glow, `glowColor` with `glowSize` in its style (topic "on-screen-text"). A nest takes adjust, so a title the person has nested can take this glow too.

## Directional and zoom blur

- dirBlur (0 to 400 px) smears the picture along a line at dirBlurAngle (-180 to 180 degrees: 0 sideways, 90 up and down). 40 to 100 px reads as speed: a car, a bike, a train passing. dirBlurAngle alone does nothing.
- zoomBlur (0 to 1) smears the picture towards its middle, so the edges streak and the picture seems to rush out. Keyed, it punches a cut in: strong on the first frame, gone a third of a second later.

The soccer club's goal clip (c9) starts on the shot of the ball hitting the net:

```json
{"op":"update_clip","clipId":"c9","patch":{"keyframes":{"zoomBlur":[{"at":0,"value":0.6,"ease":"ease_out"},{"at":10,"value":0}]}}}
```

Every adjust number is a keyframe property of the same name, so a glow can swell and settle, and a blur can come and go. Use a punch like this on one or two cuts of a video. On every cut it stops meaning anything.

## Every effect number

These are adjust numbers on a video, an image, a nest or an adjustment layer, like the six color numbers in topic "color-and-looks". 0, or left out, is off, and each is a keyframe property of the same name.

| field | range | what it does |
| --- | --- | --- |
| blur | 0 to 200 | softens the whole picture, in project pixels |
| sharpen | 0 to 1 | crisps the edges |
| grain | 0 to 1 | film grain |
| pixelate | 0 to 200 | blocks this many project pixels wide |
| split | 0 to 1 | red and blue pulled apart |
| glitch | 0 to 1 | a digital glitch |
| vhs | 0 to 1 | a worn tape |
| glow | 0 to 1 | the bright parts laid back over the picture as light |
| glowSpread | 0 to 1 | how far the glow reaches |
| glowThreshold | 0 to 1 | how bright a part must be to glow |
| dirBlur | 0 to 400 | a smear along a line, in project pixels |
| dirBlurAngle | -180 to 180 | that line's angle in degrees |
| zoomBlur | 0 to 1 | a smear towards the picture's middle |

Every number from sharpen down is drawn on the graphics card once it is above 0 (glowSpread, glowThreshold and dirBlurAngle only shape glow and dirBlur), and so is a grade; blur is not. Where there is none, the preview draws the picture plain and an export stops with a message about effects. Lights need no graphics card and look the same everywhere.

## A flare and a leak on one project

On a project whose first track is a video track: a track for lights, a lens flare, the flare crossing the frame and fading in and out, and a light leak from the right edge, larger and quicker, at 80%:

```json
[
  {"op":"add_track","track":{"id":"lights","kind":"overlay","name":"Lights"},"index":1},
  {"op":"add_clip","trackId":"lights","clip":{"id":"flare1","type":"light","light":"flare","seed":7,"color":"#ffe2b8","color2":"#7fb4ff","start":0,"duration":90,"blend":"screen","transform":{"x":0.28,"y":0.3,"scale":1,"rotation":0,"opacity":1,"fit":"cover"}}},
  {"op":"update_clip","clipId":"flare1","patch":{"keyframes":{"x":[{"at":0,"value":0.2,"ease":"ease_in_out"},{"at":90,"value":0.8}]},"transitionIn":{"kind":"fade","frames":12},"transitionOut":{"kind":"fade","frames":12}}},
  {"op":"add_clip","trackId":"lights","clip":{"id":"leak1","type":"light","light":"leak","seed":21,"color":"#ff7a2f","color2":"#ffc46b","angle":180,"size":1.2,"speed":1.5,"start":90,"duration":60,"blend":"screen","transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":0.8,"fit":"cover"}}}
]
```

## Checking your work

Read the project with `get_project`. A light's line shows its kind and every field it has, in the form a patch takes. It can have two in= tokens: in=12 straight after its own fields is how far into its own motion it starts, in frames (a split carries it on, so leave it); a later in=fade 0.40s is its way in. A picture's line shows adjust={...} and kf.zoomBlur=…

Look at the contact sheet if the editor is open: a flare's place, a leak's color against the footage, a glow that has turned the picture to haze. Then tell the person what you added and where: "A lens flare sweeps across the window under the title at 0:05, and a warm light leak crosses the cut at 0:10. Both are on the Lights track; hide it to compare."

## Common mistakes

- A light on every shot, or two lights at once. Keep them for the moments that matter.
- A glow, a flare and a shine all on one end card. Pick one beat; a flare at density 0 draws no rings over the letters.
- Embers left over the whole frame when the fire is a small part of it. Place and scale the field on the fire.
- A light that ends on a cut the next shot blends in over, so it switches off while its shot still shows.
- A light on the top track, over the titles and captions, so they glow too. Put the lights' track before the text tracks.
- A light left at blend "normal", which lays its light on flat like paint. Use "screen", or "add" for a hotter light.
- A flare with its source in the exact middle of the frame, which stacks its rings.
- Changing light alone and keeping the old kind's colors, so snow comes out orange.
- glow sent without glowThreshold, so the whole picture hazes over when a bloom was meant.
- glow put in a text's adjust, which is refused. Use the text's own glowColor and glowSize.
- A zoom blur or a big glow on every cut.
