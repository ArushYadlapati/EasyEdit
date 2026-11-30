# Titles and on-screen text

Read this when you add a title, a hook line, a list, a name tag or any other words on screen, design a trailer title, or restyle text already in a project.

## The short version

- Start with `add_text` and a preset ("title", "subtitle", "body" or "lower-third"). It uses the space's brand kit fonts and finds a free text track for you. Restyle afterward with an `update_clip` op in `edit_timeline`.
- If the guide ends with "## This space's style", its text setting and its always and never lists come before the defaults here.
- Put one idea in each text clip, about six words at most. Show no more than two sizes of text at once.
- Leave each clip up long enough to read: about 3 words a second, and never less than 1.5 s. Six words need 2 s, which is 60 frames at 30 fps. Always work from the project's own fps.
- Keep every line inside the safe area. In 9:16 that means y between 0.14 and 0.65 and x between 0.06 and 0.94, unless get_project shows a "Safe area" line with the project's own box.
- Make text readable over any footage with a shadow, an outline or a box behind it.
- Never type spaces between letters to spread a word ("C O M I N G"). Set `letterSpacing` in the style and `wrap` false, so the word stays one word on one line.
- A designed title (a trailer's, a big reveal) can take a gradient, a glow, a build letter by letter and a shine. Use those for one or two titles in a video, not for every line.
- Animate in and out quickly (6 to 12 frames at 30 fps). Most videos need no emphasis; use it on one line at most.
- Stay with the brand fonts and the sizes already in the project unless the person asks for a change.

## Start from a preset and the brand fonts

`add_text` takes up to 20 items. Each item has text, and can also have a preset, start_seconds, duration_seconds and track_id. It needs expected_version, just like `edit_timeline`. If you leave things out, it uses preset "title", starts at 0 and lasts 3 s. Give every item its own start_seconds. If you don't, they all start at 0 and stack up on separate tracks.

| Preset | Size | Weight | Align | y | Font from the brand kit |
|---|---|---|---|---|---|
| "title" | 96 px | 700 | center | 0.5 | title font |
| "subtitle" | 56 px | 500 | center | 0.6 | subtitle font |
| "body" | 40 px | 400 | center | 0.7 | body font |
| "lower-third" | 44 px | 600 | left | 0.62 | body font |

Sizes are in project pixels, so they fit the 1080-wide formats (9:16, 4:5, 1:1) and look fine at 1920 wide. `add_text` doesn't scale them. In a long_4k project, which is 3840 wide, double every size, outline and shadow: a title at 192 px, body text at 80 px.

The answer lists the new clip ids and shows the project, with each text clip's font, size, weight, color, align, x and y. The font is the brand kit's, at the weight nearest the preset's that the font has, so keep it. If you build a text clip yourself with `add_clip`, copy fontFamily and fontWeight from a text clip that `add_text` made in the same project. The examples below use Geist and Inter only as stand-ins.

A font that isn't on the guide's list gets drawn in a fallback font. Some display and script fonts only have weight 400: Anton, Archivo Black, Audiowide, Bangers, Bebas Neue, DM Serif Display, Lobster, Pacifico, Permanent Marker, Righteous and Russo One. With those, use size to set lines apart, not weight.

Build a clip by hand when you want its look set from the start. Its trackId must be a text track (get_project marks them [text]). Here is a bike shop's hook, with a manual line break and an outline:

```json
{"op":"add_clip","trackId":"t1","clip":{"type":"text","start":0,"duration":60,"text":"Flat tire?\nFixed in 10 min","transform":{"x":0.5,"y":0.3,"scale":1,"rotation":0,"opacity":1,"fit":"contain"},"style":{"fontFamily":"Geist","fontSize":96,"fontWeight":700,"color":"#ffffff","align":"center","outlineColor":"#000000","outlineWidth":8}}}
```

## Follow the space's style

If you called `get_editing_guide` with the space and the guide ends with "## This space's style", follow its text setting. "none" means no on-screen text beyond captions, so ask before you add any. "light" means a hook line and maybe an end card. "lots" means a line every few seconds. Past projects in the style list their text clips a minute and their fonts, so match those. Its always and never lists may hold text rules too, such as "always uppercase titles". When someone gives you a rule they want kept for good, offer to save it to the style with `save_style` (editors and admins can), or point them to Settings → Style.

## Hierarchy: one thing to read first

People scan a frame in under a second. Give them one obvious place to start.

- Use each preset for one job. "title" is the point or the hook. "subtitle" is the line that backs it up. "body" is for details, steps and lists. "lower-third" says who or where.
- Show two levels at most at once. Make the main line about 1.5 to 2 times the size of the second. The presets' 96 px and 56 px are a good pair.
- Use the same preset, size and y for the same job all the way through. On a study channel, "Tip 1", "Tip 2" and "Tip 3" should all be body lines at the same y, so each new one reads as the next step.
- Break lines where the meaning breaks. Put "\n" in the text ("Fresh bread\nevery Saturday") instead of letting it wrap wherever the width runs out.
- Uppercase works for short, punchy lines of up to about four words. Text clips have no uppercase switch, so type the capitals into the text. Give them room with `letterSpacing`, a share of the font size: 0.05 to 0.1 for a hook line, 0.15 to 0.6 for a wide trailer title. Use sentence case for anything longer.
- Never spread a word by typing spaces between its letters. To the layout each letter is then a word of its own, so the title breaks across lines between letters, and captions and screen readers read it as letters. Set `letterSpacing` instead.
- Lean on size and weight first, and use color second. One accent color for one key word beats a rainbow.

To color a single word, use spans. A span covers the characters from `from` up to, but not including, `to`, counted from 0, and a "\n" counts as one character. In "Fresh bread every Saturday", "Saturday" runs from 18 to 26:

```json
{"op":"update_clip","clipId":"c3","patch":{"spans":[{"from":18,"to":26,"color":"#FFD400"}]}}
```

A span can change color, fontWeight, italic and underline. It can't change size. Spans go in order, can't overlap, and each must change something. Sending spans replaces the whole list, and an empty list removes them. If you later change the text without sending spans, each span stays on its own words.

## Reading time

Work it out as seconds = the larger of 1.5 and (words ÷ 3). Then frames = seconds × the project's fps, rounded up.

| Words | Seconds | Frames at 30 fps | Frames at 24 fps |
|---|---|---|---|
| 1 to 4 | 1.5 | 45 | 36 |
| 6 | 2 | 60 | 48 |
| 9 | 3 | 90 | 72 |
| 12 | 4 | 120 | 96 |

- Past about six words, split the line into two clips. A cooking creator's "Brown the butter until it smells nutty, about 4 minutes" works better as "Brown the butter" followed by "until it smells nutty (4 min)".
- The in and out animations take time from the clip. A 60-frame clip with a 12-frame in and an 8-frame out is fully readable for only 40 frames, so add those frames on top.
- In a Short, the hook starts at frame 0 and has to be readable within 1.5 s. Keep its in animation to 8 frames or fewer.
- To lengthen a clip, move its end. Say a 9-word line starts at frame 45. It needs 90 frames, so its end goes to frame 135:

```json
{"op":"trim_clip","clipId":"c4","edge":"end","to":135}
```

- Text that repeats what someone says should appear when they say it. Caption lines in get_project give the times words are said, so start the text at that line's time. Don't put a title on screen with the same words the captions are already showing.

## Keep it inside the safe area

The safe area is the part of the frame that the apps' buttons, names and descriptions leave uncovered. These are the default boxes:

- short_9x16: clear of the top 14%, the bottom 35% and 6% at each side. That puts y between 0.14 and 0.65 and x between 0.06 and 0.94.
- Every other format: 5% clear on every side.
- If get_project shows a "Safe area" line, someone set this project's box by hand. Use that one. "Safe area 88% wide × 51% tall, centred, from 14% down" means x from 0.06 to 0.94 and y from 0.14 to 0.65.

A clip's y is the center of its whole block of text, so leave room for half the block's height. Each line is 1.2 × the font size tall by default. In a 1920-tall Short, one line of 96 px title is about 6% of the height, so keep its y at 0.17 or more (y grows downward). Two lines need y at 0.2 or more. Near the bottom, a two-line 56 px subtitle needs y at 0.61 or less. A background box adds its padding (0.3 × the font size by default) on every side.

Long text wraps at 90% of the frame's width. In 9:16 that's a little wider than the 88% safe area, so break long lines yourself. With `wrap` false in the style, a line never wraps however wide it is, so you must keep it inside the frame yourself: nothing stops it running off the edge. Work its width out before you place it: about the number of letters (spaces too) × the font size × (a letter's width + letterSpacing). A capital is about 0.7 of the font size wide in most fonts and about 0.45 in a narrow one (Anton, Bebas Neue, Barlow Condensed, Oswald, Teko). That's an estimate, so stay well inside the safe area's width and look at the contact sheet.

Captions need room too. If the project has captions, get_project shows a "Captions:" line with their y. By default they sit at about y 0.56 in 9:16 and 0.79 in every other format. While someone is talking in a captioned clip, keep other text at least 0.15 of the frame's height away from that y. In 16:9 and 4K the captions are much bigger next to the frame's height, so leave 0.25. In a Short, that usually puts titles between y 0.2 and 0.4:

```json
{"op":"update_clip","clipId":"c2","patch":{"transform":{"y":0.3}}}
```

## Lower thirds and name tags

A name tag tells people who is talking or where they are. The "lower-third" preset is left aligned, and left-aligned lines start 45% of the frame's width to the left of x. At the preset's x of 0.5, the text starts 5% from the left edge. Nudge it in:

- In 16:9, set x to 0.53 so the text starts 8% in, and y to about 0.82. That's the classic spot, as long as no captions are showing then.
- In 9:16, set x to 0.52 so the text starts 7% in. The preset's y of 0.62 sits at the bottom of the safe area, just under the default captions. With a box behind a two-line tag, use y 0.6 so the box stays inside. If captions are on, move the tag up to around y 0.2.
- With captions on in 16:9, put the tag at the top left instead: x 0.53, y 0.13.

Put the name and role in one clip, with a line break, and make the role lighter with a span. Here's a bakery's tag in 16:9 with a soft box behind it:

```json
{"op":"add_clip","trackId":"t2","clip":{"type":"text","start":90,"duration":120,"text":"Rosa Crumb\nHead baker","transform":{"x":0.53,"y":0.82,"scale":1,"rotation":0,"opacity":1,"fit":"contain"},"style":{"fontFamily":"Inter","fontSize":44,"fontWeight":600,"color":"#ffffff","align":"left","backgroundColor":"#000000","backgroundOpacity":0.7},"spans":[{"from":11,"to":21,"fontWeight":400}],"animationIn":{"preset":"slide_right","frames":10},"animationOut":{"preset":"fade","frames":8}}}
```

Show a tag for 3 to 4 s (90 to 120 frames at 30 fps), the first time each person appears. Don't bring it back every time they're on screen. For a soccer club's match recap with three interviews, that's three tags, one per player.

## Contrast: readable over any footage

White text alone gets lost on bright skies, snow, white walls and kitchen counters. The contact sheet's frames are small and come only while the editor is open, so assume some of the footage is bright and give text one of these. They run from lightest touch to heaviest, and each shows only once its color is set:

- **Shadow**: `shadowColor`, `shadowBlur`, `shadowX` and `shadowY` in project pixels, plus `shadowOpacity` (0 to 1, 0.6 by default). The editor starts a 96 px title at blur 14 and y 6. That's about 15% and 6% of the font size, and it works at any size.
- **Outline**: `outlineColor` and `outlineWidth`, which is how far in pixels the outline reaches out from the letters. The editor starts at about 8% of the font size: 8 px for 96 px, 4 px for 44 to 56 px. A thick outline, 12% or more, gives the bold sticker look. On thin fonts, outlines look fuzzy, so use a shadow or a box instead.
- **Background box**: `backgroundColor`, `backgroundOpacity` (1 by default, and the editor starts at 0.8 black), `backgroundPadding` and `backgroundRadius` (both shares of the font size, 0.3 and 0.2 by default). This is the best choice for body text, lists and name tags over busy footage.

Style patches merge, so send only the fields you're changing. Setting `shadowColor`, `outlineColor` or `backgroundColor` to null removes that effect, so `{"outlineColor": null}` inside style takes an outline off.

```json
{"op":"update_clip","clipId":"c1","patch":{"style":{"shadowColor":"#000000","shadowBlur":14,"shadowY":6,"shadowOpacity":0.6}}}
```

A box in the business's own colors (ask the person for them) can look cleaner than white on black. Here's a cream box with dark brown text for a bakery's opening-hours line:

```json
{"op":"update_clip","clipId":"c5","patch":{"style":{"color":"#3b2416","backgroundColor":"#fff4e0","backgroundOpacity":0.9,"backgroundPadding":0.35}}}
```

Light text needs a dark shadow, outline or box, and dark text needs a light one. Never leave yellow or pastel text bare over footage you haven't seen.

A small, thin, widely spaced line is the easiest to lose. In one trailer, a 34 px line with letterSpacing 0.45 over lit shop fronts lost whole letters, even with a soft shadow. Over bright or busy footage, make such a line larger and heavier, or give it something to sit on: a box, or a shadow dark and wide enough to show against the brightest part behind it.

## Motion: in, out and emphasis

Set these on a text clip with `update_clip`, or put them in the clip when you build it with `add_clip`. Each one is replaced whole, and null removes it.

- `animationIn` presets: "fade", "pop", "slide_up", "slide_down", "slide_left", "slide_right", "typewriter", "scale_punch" and "custom" (below). `animationOut` has the same ones except "typewriter" and "scale_punch". A slide names the way the text moves and travels 8% of the frame, so "slide_up" rises into place.
- Lengths at 30 fps: 6 to 12 frames in, 6 to 8 out. Scale these to the project's fps (at 24 fps, 5 to 10 in).
- "typewriter" reveals the characters evenly over its frames. Give it about one frame per character, and use it only for short lines, never a long hook.
- Pick one in animation for each job and stick with it. You might use "pop" for hook lines, "slide_up" for list items and "fade" for anything calm.
- `emphasis` runs for the whole clip: "pulse" grows and shrinks by 5% every 0.8 s, and "shake" jitters. Text that keeps moving looks like a gimmick and is harder to read, so most videos need none. To make a word stand out, give it a span. To light words as they're said, use captions.
- If one line truly needs emphasis, keep it small. `amount` scales how far it moves and `speed` how fast, both 1 when left out: `{"preset":"pulse","amount":0.5}` is a pulse half as big.

A student council's "Vote Thursday" line pops in and fades out, with "Thursday" (characters 5 to 13) in gold:

```json
{"op":"update_clip","clipId":"c6","patch":{"animationIn":{"preset":"pop","frames":8},"animationOut":{"preset":"fade","frames":6},"spans":[{"from":5,"to":13,"color":"#FFD400"}]}}
```

Use emphasis on one line in a video at most, and never on body text. For more on motion, read the transitions-and-motion topic.

A way in or out can also move the text a piece at a time, which is how a title builds:

- `by` is what moves on its own: "line", "word" or "letter" ("clip", the whole text, when left out).
- `stagger` runs from 0, every piece together, to 1, one after another with no overlap. 0.5 when left out.
- `order` is which piece goes first: "forward", "backward", "center" (from the middle out), "edges" (from both ends in) or "random" (the same shuffle every time).
- `ease` re-times the whole thing, on top of the preset's own curve.
- frames is the whole build, not each piece's. Eight letters one after another in 24 frames give each letter a few frames, so keep a letter build to titles of a few words.
- The preset "custom" moves from a state you set: `from` with x and y in font sizes (-4 to 4, right and down), scale (0 to 4), rotation (-360 to 360), opacity (0 to 1) and blur (0 to 100 px). In goes from it to rest, out from rest to it. custom needs from, and no other preset takes it.
- "typewriter" always types letter by letter, and ignores by, stagger and order.

Letters that rise out of a blur, from the middle of the word outward, over 24 frames:

```json
{"op":"update_clip","clipId":"c6","patch":{"animationIn":{"preset":"custom","frames":24,"by":"letter","stagger":0.4,"order":"center","from":{"y":0.5,"opacity":0,"blur":10}}}}
```

Builds are for titles. A list item, a name tag or a caption-sized line should come in whole, with a fade or a slide.

## Gradient, glow and shine

These are for a title that should look designed: a trailer's name, a product reveal, an end card. A video takes one such look, used on its one or two big titles. Body text, lists and name tags stay plain.

- **Gradient**: `gradientColor` makes the fill travel from the style's color to this one, over the letters' own height. `gradientAngle` is the way it travels, -180 to 180 degrees: 90 top to bottom (when left out), 0 left to right. Two colors close in brightness read as one rich color; gold is a pale gold to a deeper amber, top to bottom.
- **Glow**: `glowColor` and `glowSize` together give light round the letters: a hot core, nearly white, along their edges, and a soft falloff that runs on from letter to letter and fades out by about 1.5 times glowSize. Always send both: the size is 0 until you set it, and a color alone draws nothing. About a quarter of the font size is a good size (40 for a 160 px title). `glowStrength` runs 0 to 3: 1 (when left out) is soft, 2 is strong, 3 is hot. A glow in the title's own color, or a warmer one, looks like light. A dark glow works like a soft shadow all round.
- **Shine**: `shine` sends a band of light across the letters once, or again and again. `{"at":30,"frames":20}` crosses once, starting 30 frames into the clip and taking 20 frames. at counts from the clip's start and may be negative; frames runs 1 to 600. Add `every` (frames from one crossing's start to the next, at least frames) to repeat it, and angle (-80 to 80, 20 when left out), width (0.02 to 1 of the text's width, 0.25), color (white) and strength (0 to 1, 0.8) if those don't suit. null removes it. It adds its light to the letters and blooms a little past their edges where it crosses, and while it crosses it dims white or pale letters slightly away from the band, so it shows on a white title too. Time it to start as the build ends, so the title lands, then shines.
- **Opening out**: keyframes on `letterSpacing` widen a title as it plays, a slow trailer move. The lines are broken once, at the widest spacing the keyframes reach, so set `wrap` false and break lines yourself.
- To take a look off, send its color as null: `gradientColor`, `glowColor`, `outlineColor`, `shadowColor` or `backgroundColor`, and `shine` null.

## Every style field

A text's look is its style, and update_clip's style patch merges key by key. These are its numbers, each with its range; the colors are hex, and each look shows only once its color is set:

| field | range | what it does |
| --- | --- | --- |
| letterSpacing | -0.2 to 2 | the room after each letter, a share of the font size; 0 is the font's own |
| lineHeight | 0.5 to 4 | each line's height, times the font size (1.2 when left out) |
| outlineWidth | 0 to 200 | with outlineColor: how far the outline reaches, in project pixels |
| shadowBlur | 0 to 400 | with shadowColor: the shadow's softness, in project pixels |
| shadowX | -1000 to 1000 | the shadow's offset to the right, in project pixels |
| shadowY | -1000 to 1000 | the shadow's offset down, in project pixels |
| shadowOpacity | 0 to 1 | how strong the shadow is |
| backgroundOpacity | 0 to 1 | with backgroundColor: how solid the box is |
| backgroundPadding | 0 to 3 | the box's room round the lines, times the font size |
| backgroundRadius | 0 to 2 | the box's corners, times the font size |
| gradientAngle | -180 to 180 | with gradientColor: the way the fill travels, 90 top to bottom when left out |
| glowSize | 0 to 400 | with glowColor: the glow's size in project pixels, its falloff fading out by about 1.5 times it; 0 until set |
| glowStrength | 0 to 3 | 1 (when left out) is soft, 3 is hot |

wrap, italic and underline are true or false.

## A designed title, step by step

Here is a bike shop's race-day trailer in 16:9 at 30 fps (1920 wide). Its title "RACE DAY" comes in at 3 seconds (frame 90) and stays 4 seconds (120 frames). Build it one change at a time, so the person can undo any step, and look between steps.

1. The words, wide and on one line, in the space's title font. Bebas Neue is the bike shop's; yours is the fontFamily and fontWeight of a "title" that `add_text` makes in the project, or the font the person asks for. Bebas Neue has only weight 400, so the size does the work. A letter spacing of 0.35 spreads the letters without one typed space. "RACE DAY" is then about 8 × 160 × (0.45 + 0.35) = 1,024 px wide, and 1,152 at the 0.45 step 4 opens it to: well inside the 1,728 px of the safe area:

```json
{"op":"add_clip","trackId":"t1","clip":{"type":"text","start":90,"duration":120,"text":"RACE DAY","transform":{"x":0.5,"y":0.45,"scale":1,"rotation":0,"opacity":1,"fit":"contain"},"style":{"fontFamily":"Bebas Neue","fontSize":160,"fontWeight":400,"color":"#fff1c1","align":"center","letterSpacing":0.35,"wrap":false}}}
```

2. The fill and its edge: a pale gold falling to amber, a thin dark outline so it holds on bright footage, and a warm glow a quarter of the font size. The add's answer gave the new clip's id, t9 here:

```json
{"op":"update_clip","clipId":"t9","patch":{"style":{"gradientColor":"#d98a1c","outlineColor":"#2a1400","outlineWidth":3,"glowColor":"#ff8a00","glowSize":40}}}
```

3. The way in and out: the letters rise out of a blur from the middle out over 24 frames, and the whole title fades out over its last 12:

```json
{"op":"update_clip","clipId":"t9","patch":{"animationIn":{"preset":"custom","frames":24,"by":"letter","stagger":0.5,"order":"center","from":{"y":0.4,"opacity":0,"blur":12}},"animationOut":{"preset":"fade","frames":12}}}
```

4. One shine as the build ends, and the spacing opening out a little across the clip:

```json
{"op":"update_clip","clipId":"t9","patch":{"shine":{"at":30,"frames":20},"keyframes":{"letterSpacing":[{"at":0,"value":0.35},{"at":119,"value":0.45}]}}}
```

5. Look at it. With the editor open and showing on the person's screen, `get_project` with cursor 1000000000 returns a contact sheet of small frames. To see the title at rest, add a marker in its middle, look once a new sheet has come, then remove the marker with the id the Markers line shows:

```json
{"op":"add_marker","marker":{"at":160,"name":"look"}}
```

Once you have looked, take it away, with the id the Markers line shows in place of M:

```json
{"op":"remove_marker","markerId":"M"}
```

Check that the title sits inside the frame, that it reads against what is under it, and that nothing else is on screen with it. The frames are small, so a thin outline or a faint glow may not show; trust the numbers for those. Then tell the person what you made and where, for example: "The title RACE DAY comes in at 0:03, builds letter by letter from the middle, shines once and fades at 0:07. Its gold, glow and spacing are in the Text section if you want them quieter."

## A trailer's cards

- Give every card one type system: one font, one weight and one look (the same gradient and glow), with a size for each role. Five cards in five treatments read as five different films.
- The end title is the last beat. Let it build and shine, then hold it clean and still for at least 2 s (60 frames at 30 fps) before its way out starts, with the shine done before the hold. In one trailer the end title was readable for only 1.3 s and its date line for 0.8 s.

## Every look on one text

On a project with a text x1 on track t1: a wide title kept on one line, a soft glow, letters rising out of a blur from the middle out, one shine, a whole designed title added in one op, and the first word in its own color:

```json
[
  {"op":"update_clip","clipId":"x1","patch":{"text":"COMING SOON","style":{"letterSpacing":0.4,"wrap":false}}},
  {"op":"update_clip","clipId":"x1","patch":{"style":{"glowColor":"#00c8ff","glowSize":24}}},
  {"op":"update_clip","clipId":"x1","patch":{"animationIn":{"preset":"custom","frames":30,"by":"letter","stagger":0.4,"order":"center","from":{"y":0.6,"opacity":0,"blur":12}}}},
  {"op":"update_clip","clipId":"x1","patch":{"shine":{"at":20,"frames":24}}},
  {"op":"add_clip","trackId":"t1","clip":{"type":"text","start":120,"duration":90,"text":"THE RETURN","transform":{"x":0.5,"y":0.5,"scale":1,"rotation":0,"opacity":1,"fit":"contain"},"style":{"fontFamily":"Geist","fontSize":120,"fontWeight":700,"color":"#ffffff","align":"center","letterSpacing":0.15,"wrap":false,"gradientColor":"#ff8a00","glowColor":"#ff5a00","glowSize":30,"glowStrength":2,"outlineColor":"#3a1200","outlineWidth":3}}},
  {"op":"update_clip","clipId":"x1","patch":{"spans":[{"from":0,"to":4,"color":"#ffd400"}]}}
]
```

## Common mistakes

- Preset sizes left as they are in a 4K project, where text comes out half the size it would be at 1920 wide.
- Text in the bottom 35% of a Short, where the app's buttons and the post's description cover it.
- A title or name tag on top of the captions, or a title that repeats the words the captions show.
- Too much to read: three lines of body text up for 2 s, or a 12-word hook with a typewriter in.
- Fonts that drift away from the brand kit, or three fonts and four colors in one video.
- White text with no shadow, outline or box over footage you haven't seen.
- A small, thin, widely spaced line over bright footage with only a soft shadow under it.
- An end title that fades out before it has held still for 2 s, or a shine still crossing it as it fades.
- A left-aligned name tag left at x 0.5, so it starts right at the frame's edge.
- A video or overlay track added with `add_track` and no index. It goes last, draws on top and hides the text, so give it an index below the text tracks.
- Animations that use up the reading time, or emphasis on more than one line.
- Spaces typed between letters ("C O M I N G") to spread a title. It breaks across lines between letters. Set `letterSpacing` and `wrap` false.
- A `glowColor` sent without a `glowSize`, which draws nothing.
- A gradient, a glow, a build and a shine on every line. Keep them for the one or two titles that should look designed.
- A wide title with `wrap` false that runs past the frame's edge. Work out its width at its widest letterSpacing (see "Keep it inside the safe area"), then look at the contact sheet.
