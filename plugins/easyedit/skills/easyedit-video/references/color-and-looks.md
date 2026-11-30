# Color and looks

Read this when you change how footage looks: matching clips, adding a look like Warm or a film look, grading with wheels, curves and colors, fixing skin tones, or following a space's look.

## The short version

- Grade gently, then look. Before, `fetch` with "asset:<id>" gives each clip's measured colour (brightness, saturation, warmth) and a sheet of its frames; after, with the editor open and showing, `get_project` with cursor 1000000000 gives a contact sheet of small frames. Say exactly what you set, and ask the person to check faces and the darkest clips in the editor.
- Match first, then style. Fix the one or two clips that stand out with small `adjust` changes on those clips. Then put one look over the whole video.
- Put a whole-video look on an adjustment layer: one "adjustment" clip on its own overlay track, right above the footage and below text, captions and shapes.
- A look is a set of adjust numbers. For a strength, multiply each number. Always send all six look keys (brightness, contrast, saturation, temperature, hue, vignette) so nothing from an old look stays behind.
- Keep numbers small. Corrections run 0.05 to 0.15. Looks go on at 50% to 100% strength.
- Protect skin. With faces on screen, keep the total saturation at +0.3 or less and temperature between -0.15 and +0.35.
- Follow the space's style. Call `get_editing_guide` with the space. Look "natural" means no look, and a look id means that look on one layer.
- One look per video. Add a second only to mark a real change, like a flashback in B&W.
- For a graded, filmic feel, start from a film look (teal and orange, film print, golden hour and five more) on the adjustment layer, then adjust. The wheels, curves and eight colors are yours to use, in small steps.

## Match the clips first

Viewers barely notice a look. They do notice when one shot is bluer or darker than the shot before it. That jump reads as a mistake. So your first job is to make the clips match each other. Only then give them a look.

These clips need the most care:

- Footage from two phones or cameras. One is often warmer than the other.
- Indoor next to outdoor. Bulbs make indoor light orange, tube lights make it green, and daylight is bluer than both.
- Stock next to phone footage. Stock is often more polished, with more contrast and stronger color (stock itself is in `get_editing_guide` with topic "b-roll").
- A shot from another time of day, like a sunset clip in a midday recap.

Clips from the same phone, in the same place, in the same hour usually match already. Leave those alone.

Look first. A contact sheet shows a frame from through the project, so a clip that is darker or bluer than its neighbours often shows. Its frames are small and come only while the editor is open and showing, so check it another way too:

- Read each clip's file with `fetch` "asset:<id>": its colour on average (dark, mid-bright or bright; muted or vivid; warm, neutral or cool, with the numbers) and a sheet of its frames. A clip whose brightness or warmth sits well apart from the rest is the one to fix.
- Ask. "Do any shots look darker, bluer or more orange than the rest?" Name clips by their time so the person can answer quickly.
- Read names and events from `list_assets`. A file called "gym_tube_lights" or "pier_sunset" tells you a lot.
- Pick an anchor: the clip people see most, usually the face talking to camera. Match the others to it, not the other way around.

Fix each odd clip on the clip itself, with small numbers. The Fernbrook Foxes under-12s recap has one clip from the indoor hall (c3). Under the hall's cool white lights it's dark and a little blue next to the sunny match footage:

```json
{"op":"update_clip","clipId":"c3","patch":{"adjust":{"brightness":0.1,"temperature":0.12}}}
```

Don't make night look like day, or a gray morning look sunny. Lifting a dark clip far also brings up its grain. Clips can show different times and still match: the same skin, the same strength of color, and no shot that jumps out.

## The adjust fields

Video and image clips, adjustment layers and nests take `adjust` through an `update_clip` op. Every field is 0 when the picture is as recorded. Text, shapes and audio don't take it. A text clip's color lives in its style.

| field | range | what it does | gentle | a clear mood |
| --- | --- | --- | --- | --- |
| brightness | -1 to 1 | Multiplies the light: 0.1 is 10% brighter. Past +0.2, skies and white shirts lose detail. | ±0.05 to 0.15 | rarely needed |
| contrast | -1 to 1 | Above 0, deeper shadows and brighter highlights. Below 0, flatter and milky. | ±0.05 to 0.1 | +0.2 to 0.35, or -0.1 to -0.2 |
| saturation | -1 to 1 | How strong the colors are. -1 is black and white. | ±0.05 to 0.15 | +0.25 to 0.4, or -0.3 for muted |
| temperature | -1 to 1 | Below 0 is cooler (bluer), above 0 is warmer (more orange). | ±0.05 to 0.15 | ±0.3 to 0.5 |
| hue | -180 to 180 | Turns every color around the wheel, in degrees. Skin turns too. | leave at 0 | Dusk uses -12 |
| vignette | 0 to 1 | Darkens the corners. | 0.15 to 0.25 | 0.3 to 0.5 |

Temperature works by taking light away. Warming takes out blue and a little green, and cooling takes out red and a little green. So a strong shift also darkens the picture a little. Past about 0.4, add brightness 0.03 to 0.05 to make up for it.

adjust merges one level deep. Keys you send change, and keys you leave out keep their values. To take one change off, send it as 0. To put a clip back to as recorded, send brightness, contrast, saturation, temperature, hue, blur and vignette, all at 0.

The same field also holds blur and the stylized effects (sharpen, grain, pixelate, split, glitch, vhs), and glow and two more blurs. They aren't color, and no simple look touches them, though a film look may set grain or glow. Use them when a look or the person calls for them: topic "light-and-effects" says how. A clip's blur softens the whole picture; to blur one part, use a masked adjustment layer.

`get_project` shows what's set on each clip, like adjust={"brightness":0.1,"temperature":0.12}. Read it before you change anything, so you build on what's there.

## Looks and their strength

A look is a ready-made set of the same numbers. In the editor, the looks are in the Look menu at the top of a clip's Color section. There's no look op. You apply a look by writing its numbers into adjust.

| id | editor label | what it sets at full strength | good for |
| --- | --- | --- | --- |
| "vivid" | Vivid | contrast 0.15, saturation 0.35 | daylight sports, products, travel |
| "warm" | Warm | temperature 0.35, saturation 0.1 | food, cozy rooms, golden hour, weddings |
| "cool" | Cool | temperature -0.35, saturation 0.05 | clean tech, winter, swimming |
| "dusk" | Dusk | contrast 0.1, saturation 0.15, temperature -0.2, hue -12, vignette 0.25 | evenings, city lights, calm music |
| "fade" | Fade | brightness 0.08, contrast -0.2, saturation -0.15 | washed-out, nostalgic "aesthetic" edits, gentle vlogs |
| "vintage" | Vintage | contrast -0.1, saturation -0.25, temperature 0.3, vignette 0.45 | throwbacks, anniversaries |
| "moody" | Moody | brightness -0.1, contrast 0.2, saturation -0.3, temperature -0.15, vignette 0.3 | serious stories, rain, night |
| "drama" | Drama | brightness -0.05, contrast 0.35, saturation -0.1, vignette 0.35 | trailers, big moments, game day, mystery |
| "mono" | B&W | contrast 0.15, saturation -1 | flashbacks, timeless portraits |
| "sepia" | Sepia | contrast 0.05, saturation -1, temperature 0.55 | old photos, history pieces |

A space's style names a look by its id, so B&W is "mono" there.

To use a look at a strength, multiply each of its numbers by the strength and round to 4 decimal places. Send all six look keys, with 0 for the ones the look doesn't set. A cooking creator wants only the plated-dish shot (c7) warmer. That's Warm at 60%:

```json
{"op":"update_clip","clipId":"c7","patch":{"adjust":{"brightness":0,"contrast":0,"saturation":0.06,"temperature":0.21,"hue":0,"vignette":0}}}
```

When the six numbers are exactly one share of a look, the editor's Look menu shows that look, with Look strength beside it as a percent, so the person can drag it. Change any one of them by hand and the menu says Custom. That's one more reason to keep fixes on the clips and the look on a layer.

How strong to go:

- 100% is the look as it was designed. On everyday phone footage, 60% to 80% is often right.
- Drama (contrast 0.35) and Vivid (saturation 0.35) are the strongest. Start them at about 70% to 80% when people are on screen.
- Use B&W and Sepia at full strength. At 50%, B&W is just a muted color picture, and it looks like a mistake.
- Choose by the mood the person describes, not by the subject. A bakery's cozy morning is Warm. The same bakery's late-night "how we make it" video could be Moody.

## One look over everything: adjustment layers

An adjustment layer is a clip with no picture of its own. While it runs, it changes everything on the tracks under it, with the same adjust, grade and mask a video clip takes. Use one whenever a look should cover the whole video. You set it once, change it in one place, and the person can switch it off to compare.

Where it goes matters. Tracks draw in order, and the layer changes only the tracks before its own. Put it right after the last track with footage or photos, and before text, captions, shapes and any logo. Then titles and brand colors stay exactly as they were set. `get_project` lists the tracks in draw order, so count from the top of that list, starting at 0. In a new project (v1, t1, a1) that's index 1. With a b-roll overlay already at index 1, it's index 2.

Little Oven Bakery's Short is 27 seconds long, which is 810 frames at 30 fps. Use the project's fps from the first line of `get_project`. First add the track:

```json
{"op":"add_track","track":{"kind":"overlay","name":"Color"},"index":1}
```

The result gives the new track's id (o1 here). In the next call, add the layer from frame 0 to the end of the last clip. This one is Warm at 80%:

```json
{"op":"add_clip","trackId":"o1","clip":{"type":"adjustment","start":0,"duration":810,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"},"adjust":{"brightness":0,"contrast":0,"saturation":0.08,"temperature":0.28,"hue":0,"vignette":0}}}
```

How the layer behaves:

- Its transform's opacity is its amount: how much of the change shows. `get_project` shows it as amount=1. Its place, size and rotation do nothing.
- To turn the whole look down in one step, lower the amount. The example after this list sets the layer (c30 here, from the add result) to 0.7.
- If the video gets longer, clips past the layer's end play ungraded. Stretch it with `trim_clip`, edge "end", and to set to the video's new last frame.
- For a flashback or another real change of look, split the layer at both ends of that part with `split_clip`, then give the middle piece its own numbers, such as B&W's.
- Don't also put the look on each clip. A clip's adjust and the layer stack, so Warm on both is twice as warm.
- Hiding the Color track (`update_track` with hidden true, or the eye on the track in the editor) shows the video without it. It's an easy before and after.

```json
{"op":"update_clip","clipId":"c30","patch":{"transform":{"opacity":0.7}}}
```

Color can change over time, too. A layer takes keyframes on its colors and its opacity. The Marrow Street Ramblers' 30-second video (900 frames at 30 fps) starts in black and white and blooms into color when the chorus hits at 8 seconds (frame 240), over half a second (15 frames):

```json
{"op":"add_clip","trackId":"o1","clip":{"type":"adjustment","start":0,"duration":900,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"},"keyframes":{"saturation":[{"at":240,"value":-1,"ease":"ease_in_out"},{"at":255,"value":0}]}}}
```

Before the first keyframe the value holds at -1, and after the last one it stays at 0. at counts frames from the layer's start. A keyframed color ignores the same key in adjust.

## Wheels, curves and the eight colors

The grade does what the adjust numbers can't: it moves the shadows, the middle tones and the highlights apart, bends the contrast, and changes one color while leaving the rest. Work in small steps and look after each one. A grade a person set by hand is theirs: build on it, or ask before you replace it.

- **Wheels**: lift (the shadows), gamma (the middle tones) and gain (the highlights), each `{"x":X,"y":Y,"level":L}`, all -1 to 1. level makes that part darker or brighter. x and y push it towards a color, and the puck has to stay inside its circle. The colors sit round the wheel as on a vectorscope: up and a little left is red, up and left orange, left yellow, down and left green, down and a little right cyan (teal), right and a little down blue, up and right magenta. A push of 0.05 to 0.15 is plenty.
- **Curves**: curve (all three colors) and curveR, curveG and curveB, each a list of 2 to 16 points from x 0 to x 1, or [] for none. A gentle S, with the shadows a little down and the highlights a little up, adds contrast. Raising the first point's y fades the blacks.
- **The eight colors**: grade.colors changes the picture's own reds, oranges, yellows, greens, aquas, blues, purples or magentas, each with hue (-60 to 60 degrees), saturation and lightness (both -1 to 1). It is sent whole: a second colors replaces the first, so send every color you want changed, every time, and {} for none. Grays never change, so the colors can't fix a cast on a gray wall; the wheels do that. Skin sits in orange: keep orange's hue turn to 5 or less, and its saturation change small.
- The grade merges part by part, so sending a curve leaves the wheels alone. The grade is drawn on the graphics card, like the stylized effects.

The Fernbrook Foxes' sunny recap, on its Color layer (c30): warmer highlights, slightly cooler shadows and a gentle S, then a deeper sky with quieter grass:

```json
[
  {"op":"update_clip","clipId":"c30","patch":{"grade":{"lift":{"x":0.05,"y":-0.08,"level":0},"gain":{"x":-0.06,"y":0.06,"level":0},"curve":[{"x":0,"y":0},{"x":0.25,"y":0.22},{"x":0.75,"y":0.78},{"x":1,"y":1}]}}},
  {"op":"update_clip","clipId":"c30","patch":{"grade":{"colors":{"blue":{"saturation":0.2,"lightness":-0.15},"aqua":{"saturation":0.1},"green":{"saturation":-0.2}}}}}
]
```

A study channel's clip under office tube lights (c4) has a green cast that temperature can't take out. Push the middle tones a little towards magenta:

```json
{"op":"update_clip","clipId":"c4","patch":{"grade":{"gamma":{"x":0.06,"y":0.06,"level":0}}}}
```

## Film looks

A film look is a whole grade with a name: wheels, curves and colors made to go together, with a few adjust numbers of its own. There are eight, each with the patch that puts it on, written here for a clip c1. Send it as an `update_clip`'s patch as it stands, with your clip's id. Don't copy a look's numbers from memory or make one up.

- "teal_orange", Teal and orange: shadows and skies go teal while skin stays warm, the look of a big action film.

```json
{"op":"update_clip","clipId":"c1","patch":{"grade":{"lift":{"x":0.2,"y":-0.346,"level":0},"gamma":{"x":-0.061,"y":0.051,"level":0},"gain":{"x":-0.092,"y":0.077,"level":0},"curve":[{"x":0,"y":0},{"x":0.25,"y":0.21},{"x":0.75,"y":0.79},{"x":1,"y":1}],"curveR":[],"curveG":[],"curveB":[],"colors":{"orange":{"saturation":0.2},"yellow":{"hue":-8,"saturation":-0.1},"green":{"hue":25,"saturation":-0.35},"aqua":{"hue":6,"saturation":0.15},"blue":{"hue":-22,"saturation":0.1},"purple":{"hue":-15,"saturation":-0.3},"magenta":{"saturation":-0.3}}}}}
```

- "bleach_bypass", Bleach bypass: hard contrast with most of the color drained out, silvery and gritty.

```json
{"op":"update_clip","clipId":"c1","patch":{"adjust":{"saturation":-0.4,"grain":0.12},"grade":{"lift":{"x":0.106,"y":-0.106,"level":0},"gamma":{"x":0,"y":0,"level":0},"gain":{"x":0,"y":0,"level":0},"curve":[{"x":0,"y":0},{"x":0.2,"y":0.12},{"x":0.5,"y":0.5},{"x":0.8,"y":0.9},{"x":1,"y":1}],"curveR":[],"curveG":[],"curveB":[],"colors":{"red":{"saturation":-0.1},"orange":{"saturation":0.15},"blue":{"saturation":-0.2}}}}}
```

- "film_print", Film print: gentle contrast, warm highlights, cooler shadows, deeper reds and quieter greens.

```json
{"op":"update_clip","clipId":"c1","patch":{"adjust":{"grain":0.1},"grade":{"lift":{"x":0.192,"y":-0.161,"level":0},"gamma":{"x":0,"y":0,"level":0},"gain":{"x":-0.087,"y":0.05,"level":0},"curve":[{"x":0,"y":0.03},{"x":0.2,"y":0.17},{"x":0.5,"y":0.52},{"x":0.8,"y":0.86},{"x":1,"y":0.97}],"curveR":[],"curveG":[],"curveB":[{"x":0,"y":0.02},{"x":0.5,"y":0.48},{"x":1,"y":0.96}],"colors":{"red":{"hue":4,"saturation":0.08,"lightness":-0.08},"orange":{"saturation":0.08},"yellow":{"hue":-6,"saturation":-0.1},"green":{"hue":10,"saturation":-0.25,"lightness":-0.05},"aqua":{"hue":5,"saturation":-0.1},"blue":{"hue":-10,"saturation":-0.1,"lightness":-0.1}}}}}
```

- "cool_thriller", Cool thriller: blue-green shadows, crushed blacks, the warm colors held back.

```json
{"op":"update_clip","clipId":"c1","patch":{"adjust":{"saturation":-0.2,"vignette":0.2},"grade":{"lift":{"x":0.191,"y":-0.11,"level":0},"gamma":{"x":0.06,"y":-0.104,"level":-0.06},"gain":{"x":0.09,"y":-0.107,"level":0},"curve":[{"x":0,"y":0},{"x":0.25,"y":0.17},{"x":0.7,"y":0.72},{"x":1,"y":0.96}],"curveR":[],"curveG":[],"curveB":[],"colors":{"red":{"saturation":-0.25},"orange":{"saturation":-0.1},"yellow":{"hue":10,"saturation":-0.5},"green":{"hue":15,"saturation":-0.45},"blue":{"lightness":-0.1},"purple":{"saturation":-0.3},"magenta":{"saturation":-0.4}}}}}
```

- "warm_film", Warm film: warm light, lifted blacks, muted blues, a little grain and a soft glow.

```json
{"op":"update_clip","clipId":"c1","patch":{"adjust":{"grain":0.1,"glow":0.15,"glowSpread":0.5,"glowThreshold":0.7},"grade":{"lift":{"x":-0.069,"y":0.098,"level":0},"gamma":{"x":-0.077,"y":0.064,"level":0},"gain":{"x":-0.123,"y":0.086,"level":0},"curve":[{"x":0,"y":0.04},{"x":0.3,"y":0.3},{"x":0.7,"y":0.74},{"x":1,"y":0.96}],"curveR":[],"curveG":[],"curveB":[],"colors":{"orange":{"saturation":0.15},"yellow":{"hue":-8,"saturation":0.05},"green":{"hue":-14,"saturation":-0.2},"aqua":{"saturation":-0.15},"blue":{"hue":-6,"saturation":-0.2},"purple":{"saturation":-0.2}}}}}
```

- "day_for_night", Day for night: daylight footage made to read as night, dark, blue and nearly colorless.

```json
{"op":"update_clip","clipId":"c1","patch":{"adjust":{"contrast":0.1,"saturation":-0.3,"vignette":0.35},"grade":{"lift":{"x":0.181,"y":-0.085,"level":0},"gamma":{"x":0.153,"y":-0.129,"level":-0.25},"gain":{"x":0.287,"y":-0.201,"level":-0.45},"curve":[{"x":0,"y":0},{"x":0.5,"y":0.4},{"x":1,"y":0.85}],"curveR":[],"curveG":[],"curveB":[],"colors":{"red":{"saturation":-0.5},"orange":{"saturation":-0.5,"lightness":-0.15},"yellow":{"saturation":-0.6,"lightness":-0.2},"green":{"saturation":-0.5,"lightness":-0.1},"aqua":{"saturation":-0.2},"blue":{"lightness":-0.15},"magenta":{"saturation":-0.5}}}}}
```

- "faded_matte", Faded matte: blacks lifted to a soft gray, whites held back, colors a little quieter.

```json
{"op":"update_clip","clipId":"c1","patch":{"adjust":{"saturation":-0.12},"grade":{"lift":{"x":0.007,"y":-0.08,"level":0},"gamma":{"x":0,"y":0,"level":0},"gain":{"x":-0.069,"y":0.04,"level":0},"curve":[{"x":0,"y":0.1},{"x":0.25,"y":0.28},{"x":0.75,"y":0.76},{"x":1,"y":0.93}],"curveR":[],"curveG":[],"curveB":[],"colors":{"red":{"saturation":-0.1},"green":{"saturation":-0.2},"blue":{"hue":-6,"saturation":-0.15},"magenta":{"saturation":-0.2}}}}}
```

- "golden_hour", Golden hour: golden highlights that glow, warm greens and a deeper sky.

```json
{"op":"update_clip","clipId":"c1","patch":{"adjust":{"saturation":0.08,"vignette":0.12,"glow":0.2,"glowSpread":0.6,"glowThreshold":0.65},"grade":{"lift":{"x":0.009,"y":0.1,"level":0},"gamma":{"x":-0.077,"y":0.064,"level":0.04},"gain":{"x":-0.168,"y":0.109,"level":0},"curve":[{"x":0,"y":0},{"x":0.3,"y":0.28},{"x":0.7,"y":0.74},{"x":1,"y":1}],"curveR":[],"curveG":[],"curveB":[],"colors":{"red":{"saturation":0.1},"orange":{"saturation":0.2,"lightness":0.05},"yellow":{"hue":-12,"saturation":0.15},"green":{"hue":-18,"saturation":-0.15},"aqua":{"hue":14,"saturation":-0.1},"blue":{"saturation":-0.15,"lightness":-0.1}}}}}
```

None takes a look off: every wheel, curve and color back at rest, keeping a LUT. Send it with the last look's own adjust numbers at 0 in the same patch (Warm film's grain and glow, say):

```json
{"op":"update_clip","clipId":"c1","patch":{"grade":{"lift":{"x":0,"y":0,"level":0},"gamma":{"x":0,"y":0,"level":0},"gain":{"x":0,"y":0,"level":0},"curve":[],"curveR":[],"curveG":[],"curveB":[],"colors":{}}}}
```

How to use one:

- It replaces the wheels, curves and colors the picture had, keeps its LUT, and sets only the look's own adjust numbers. So put the look on first, then change what you like. The editor's Film look menu then says Custom, which is fine.
- One look put on over another leaves the first look's own numbers behind (Warm film's grain and glow, say). Send those at 0 in the same patch.
- For the whole video, put the look on the adjustment layer. Its amount turns the look down, so 0.6 is a lighter touch. Use a film look or a simple look like Warm, not both.
- Day for night and Bleach bypass are strong, and Teal and orange pushes skin warmer. Look at the sheet, and ask the person to check faces.

If `get_project` shows a "LUTs:" line, someone loaded color tables (.cube files) into the project. Don't build one yourself. Use a loaded one by the id that line gives, in the grade, with lutAmount from 0 to 1. A film look keeps it:

```json
{"op":"update_clip","clipId":"c30","patch":{"grade":{"lut":"lut1","lutAmount":0.6}}}
```

## Skin tones

Skin is the color everyone checks. People forgive a sky that's a little too blue. They don't forgive an orange face.

With faces on screen, keep the total (the clip's adjust plus the layer's numbers times its amount) within these limits:

- saturation +0.3 or less,
- temperature from -0.15 to +0.35,
- contrast +0.25 or less, so faces don't get hard shadows,
- hue at 0 in your own fixes. A hue turn moves skin toward green or purple.

So on people talking to camera, use Vivid at 80% or less, Drama at 70%, Dusk at 70% and Cool at 40%. Warm, Fade, Vintage, Moody and B&W fit at full strength.

When a face looks wrong, fix that clip:

- Gray or bluish (shade, a cloudy day, cool white LEDs): temperature +0.1 to +0.2, saturation +0.05.
- Orange or red (warm bulbs, candlelight, stage lights at a gig): temperature -0.1 to -0.2, saturation -0.1.
- Green (tube lights in offices, gyms and classrooms): temperature won't fix it. Push the gamma wheel a little towards magenta, as above, and lower saturation by 0.05.
- Shiny or harsh (direct sun, a phone flash): contrast -0.1.
- Under colored stage lights, like purple or green, no setting brings skin back. Suggest B&W for those clips, or for the whole video, and ask first.

A face in shadow is harder. Brightness on the whole clip also brightens the bright window behind them. When the speaker stays in one place, light just the face with a masked layer. A study channel's 3-minute video (5,400 frames at 30 fps) has the host sitting left of center. This layer goes on its own overlay track just before the Color track, so the look goes over it. Clips on one track can't overlap:

```json
{"op":"add_clip","trackId":"o2","clip":{"type":"adjustment","start":0,"duration":5400,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"},"adjust":{"brightness":0.1,"temperature":0.05},"mask":{"shape":"ellipse","x":0.35,"y":0.42,"width":0.3,"height":0.6,"feather":0.6}}}
```

The mask's x and y are its center and width and height its size, all shares of the frame. feather softens its edge, as a share of its shorter side. If the speaker moves around, skip the mask and ask the person to fix it in the editor.

A mask goes on a video, an image, a nest or an adjustment layer: {"shape":"rect" or "ellipse","x","y","width","height","feather","invert"}. x and y run -1 to 2, width and height 0.01 to 3, as shares of the picture as it is shown (an adjustment layer's, of the frame); feather 0 to 1; invert true shows everything but the mask. null removes it. Keyframes maskX, maskY, maskWidth and maskHeight move and grow it.

## Blend, green screen, corners and flips

- blend is how a clip mixes with what is under it, on a video, image, text, shape, nest or light: "normal", "multiply", "screen", "overlay", "darken", "lighten", "add", "soft-light", "hard-light" or "difference". "screen" and "add" lay light over footage (a flare, a stock light leak, sparks on black); "multiply" darkens, as a shadow does.
- chroma takes one color out of a video or image, as a green screen does: {"color":"#00ff00","tolerance":T,"softness":S}, tolerance and softness 0 to 1. Raise tolerance until the backdrop is gone, then softness until the edge stops buzzing. null removes it.
- rounding (0 to 1) rounds a video's or image's corners. transform flipH and flipV (true or false) mirror a clip.

## Every color change on one project

On a project with videos c1 and c2 and an overlay track o1 over them: a bloom on c1, a zoom blur that hits on c2's first frame, a deeper sky on c1, and an adjustment layer on o1 that blurs a face as it moves:

```json
[
  {"op":"update_clip","clipId":"c1","patch":{"adjust":{"glow":0.6,"glowSpread":0.6,"glowThreshold":0.7}}},
  {"op":"update_clip","clipId":"c2","patch":{"keyframes":{"zoomBlur":[{"at":0,"value":0.6,"ease":"ease_out"},{"at":10,"value":0}]}}},
  {"op":"update_clip","clipId":"c1","patch":{"grade":{"colors":{"blue":{"hue":-8,"saturation":0.25,"lightness":-0.2},"aqua":{"saturation":0.15,"lightness":-0.1}}}}},
  {"op":"add_clip","trackId":"o1","clip":{"id":"blur1","type":"adjustment","start":0,"duration":180,"transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"cover"},"adjust":{"blur":24},"mask":{"shape":"ellipse","x":0.43,"y":0.27,"width":0.12,"height":0.26,"feather":0.3},"keyframes":{"maskX":[{"at":0,"value":0.41},{"at":45,"value":0.43},{"at":89,"value":0.46}],"maskY":[{"at":0,"value":0.28},{"at":89,"value":0.26}]}}}
]
```

## Matching a space's style

Before you grade, call `get_editing_guide` with the space. If the guide ends with "## This space's style", read its look field, its always and never lists, and its notes.

- look "natural": no look. Only fix clips that stand out. Don't add a look because it would "pop", unless the person asks.
- look set to an id, like "vivid": put that look on one adjustment layer over the whole video. The style saves the look, not a strength. Start at full strength, and lower it only as far as the skin limits need. Then say so: "Vivid at 80%, so faces don't go orange."
- No look saved and nobody asked: leave the color natural, apart from fixing clips that stand out. You can offer a look in one line.
- always and never may hold color rules, like "never black and white". The notes may describe it in words, like "bright and clean, like the shop." Follow them.

The references help when the field is empty, or when you want the strength:

- A past project lists the looks its clips used, by id, and how often. If one look leads the count, that's their look. To copy it exactly, find that project with `list_projects`, read it with `get_project`, and copy its adjust numbers and its layer's amount.
- An analyzed video lists its average brightness and saturation (0 to 1) and warmth (-1 is blue, 1 is orange). Warmth above about 0.2 leans toward Warm or Vintage, and below about -0.2 toward Cool, Dusk or Moody. Low saturation points to Fade, Vintage or Moody, and near 0 is black and white. These are averages of the footage, though. A sunny beach video is warm with no look at all, so treat them as hints.
- The frame sheets are better. `get_editing_guide` with topic "style" and the space returns a grid of frames, with their times, for up to 6 of the newest analyzed videos, when your client can show images. Look at the whites (creamy is warm, clean is natural, bluish is cool), the shadows (deep black means contrast, milky gray means Fade or Vintage), how strong the colors are, whether the corners are dark, and the skin.
- A link gives a title and an author at most, and from Vimeo a length and a description. Don't guess colors from a title.

When the person settles on a look they want every time ("always this warm feel"), offer to save it. Editors and admins can call `save_style` with the space and `fields` set to `{"look":"warm"}`. Or point them to the Look field on the space's Settings → Style page. Never save a look they haven't agreed to.

When you're done, read the project with `get_project`, and look at the contact sheet if the editor is open. Check that the layer runs the whole video, that no clip carries the look twice, and that the totals stay inside the skin limits. Then tell them plainly, for example: "I added Warm at 80% on a new Color track under the titles, and warmed the gym clip at 0:12 a little. Drag Look strength in the Color section to change it, or hide the Color track to compare." People can undo any change from the editor's Activity list.

## Common mistakes

- The same look on each clip and on a layer. They stack, and the video comes out twice as warm. Pick one place.
- Switching looks by sending only the new look's keys. The old look's vignette or hue stays behind. Send all six.
- The adjustment layer on the top track. It recolors titles, captions, shapes and the logo. Put it under them.
- A layer that ends before the video does, so the last clips play ungraded. Stretch it with `trim_clip`.
- B&W or Sepia at half strength. That's a washed-out color picture, not black and white.
- Vivid at full strength on people talking. Faces go orange.
- Turning hue to fix a color cast. It turns skin too. Use temperature for blue or orange, and the gamma wheel for green.
- Sending only the colors you're changing now. colors is sent whole, so the ones you leave out go back to as recorded.
- A film look put on over another without the first look's numbers at 0, so its grain or glow stays behind.
- Wheel pushes of 0.3 or more. On real footage 0.05 to 0.15 is already a clear change.
- Adding a look when the style says "natural", or saving a look to the style without asking.
