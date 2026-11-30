# Light and effects

Read this when you add a lens flare, a light leak, rays, dust, sparks, embers, snow or bokeh, make a picture glow or bloom, or use a directional or zoom blur.

## The short version

- Lights and glows are finishing touches. A video takes one or two, at the moments that matter: a title, a reveal, the change of mood. Most shots get none.
- A light is a clip that draws light by itself, with no file: `add_clip` of type "light" on an overlay track after the footage's tracks and before the text. Give it blend "screen".
- Pick the kind from what is in the shot: a flare where the sun or a lamp is, a leak over a warm memory, rays through a window, dust in a quiet room, embers near a fire, snow in winter, bokeh for a soft night or a product, sparks on a hit.
- Keep it under the picture: opacity 0.5 to 0.9, and a fade in and out of 10 to 15 frames at 30 fps.
- Glow lays a picture's bright parts back over it as light. Send `glowThreshold` with it: about 0.7 blooms only the highlights, 0 hazes everything. Keep glow under about 0.7.
- A zoom blur keyed from 0.6 to 0 over 10 frames punches a cut in. A directional blur smears along a line.
- Glow, the zoom blur and the directional blur are drawn on the graphics card. Lights are not.
- Look at the contact sheet after a change, if the editor is open. Its frames are small, so faint dust or snow may not show; go by the numbers too.

## The eight lights

| light | what it draws | good for | start with |
| --- | --- | --- | --- |
| "flare" | a bright core, a streak and soft rings on a line through the frame's middle | a sunlit shot, a title reveal | source near x 0.28, y 0.3; key x to sweep it |
| "leak" | two to four large warm patches drifting in from an edge | a cut between warm memories, an opening | 30 to 45 frames over a cut, opacity 0.7 |
| "rays" | a fan of soft beams from its source that shimmer slowly | sky, a window, trees | source on the bright spot |
| "dust" | small soft motes drifting at several depths | a workshop, a kitchen, an old room | density 0.3 to 0.5, opacity 0.6 |
| "sparks" | quick bright streaks that fly, fall and die | a hit, welding, a celebration | one to two seconds on the moment |
| "embers" | slow glows that rise, flicker and sway | a fire, a dramatic title | density 0.4, opacity 0.8 |
| "snow" | flakes falling at several depths | winter | density 0.5 |
| "bokeh" | large soft discs that drift and breathe | a dreamy shot, a product, a city at night | size 1 to 1.5, opacity 0.6 |

Its fields, each with what it does (the guide's Light section has every range and each kind's starting colors):

- light, seed and color are needed. seed is a whole number from 0 to 999999: another seed is another scatter of the same light. color2 is a second tint, or null for one color. Start from the kind's own colors in the guide, unless the person wants a tint.
- size (0.1 to 4, 1 when left out) is a flare's glare or a mote's size. density (0 to 1, 0.5) is how many: motes, a flare's rings, a leak's patches, rays. speed (0 to 4, 1) is how fast it lives, and 0 holds it still. angle (-180 to 180 degrees) turns the kind's own way: a leak at angle 0 comes in over the left edge, at 180 over the right.
- transform x and y is a flare's or rays' source, and the middle of the field for the others. scale, rotation and opacity work as on any clip, and so do keyframes on those five.
- Lights take transitions except crossfade and push. A fade in and out is almost always right.
- Changing light alone changes only the kind. Send the new kind's colors with it, and the source's place for a flare or rays.

## Placing a light

In a project whose tracks are v1, t1 and a1, a track for lights goes at index 1: after the footage, before the text:

```json
{"op":"add_track","track":{"id":"lights","kind":"overlay","name":"Lights"},"index":1}
```

Little Oven Bakery's window shot starts at frame 120 and the title lands on it at frame 150, at 30 fps. A flare sweeps across the glass for two seconds while the title holds, fading in and out:

```json
{"op":"add_clip","trackId":"lights","clip":{"id":"flare1","type":"light","light":"flare","seed":7,"color":"#ffe2b8","color2":"#7fb4ff","start":150,"duration":60,"blend":"screen","transform":{"x":0.3,"y":0.3,"scale":1,"rotation":0,"opacity":0.8,"fit":"cover"},"keyframes":{"x":[{"at":0,"value":0.25},{"at":59,"value":0.6,"ease":"ease_in_out"}]},"transitionIn":{"kind":"fade","frames":12},"transitionOut":{"kind":"fade","frames":12}}}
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

## Glow and bloom

adjust.glow (0 to 1) on a video, an image, a nest or an adjustment layer blurs the picture's bright parts and lays them back over it as light. Two numbers shape it, and alone they change nothing:

- glowThreshold (0 to 1) is how bright a part must be to glow. Send it every time with glow: about 0.7 blooms only the highlights (street lights, the sun on water, a white shirt in the sun), and 0 makes the whole picture glow as a soft haze.
- glowSpread (0 to 1) is how far the light reaches: 1.5% of the frame's shorter side at 0, 8% at 1.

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

These are drawn on the graphics card. Where there is none, the preview draws the picture plain and an export stops with a message about effects. Lights need no graphics card and look the same everywhere.

## Checking your work

Read the project with `get_project`. A light's line shows its kind and every field it has, in the form a patch takes. It can have two in= tokens: in=12 straight after its own fields is how far into its own motion it starts, in frames (a split carries it on, so leave it); a later in=fade 0.40s is its way in. A picture's line shows adjust={...} and kf.zoomBlur=…

Look at the contact sheet if the editor is open: a flare's place, a leak's color against the footage, a glow that has turned the picture to haze. Then tell the person what you added and where: "A lens flare sweeps across the window under the title at 0:05, and a warm light leak crosses the cut at 0:10. Both are on the Lights track; hide it to compare."

## Common mistakes

- A light on every shot, or two lights at once. Keep them for the moments that matter.
- A light on the top track, over the titles and captions, so they glow too. Put the lights' track before the text tracks.
- A light left at blend "normal", which lays its light on flat like paint. Use "screen", or "add" for a hotter light.
- A flare with its source in the exact middle of the frame, which stacks its rings.
- Changing light alone and keeping the old kind's colors, so snow comes out orange.
- glow sent without glowThreshold, so the whole picture hazes over when a bloom was meant.
- glow put in a text's adjust, which is refused. Use the text's own glowColor and glowSize.
- A zoom blur or a big glow on every cut.
