# Ads and product videos

Read this when you cut an ad, a sponsored video or a product video: a 6-second bumper, a 15- or 30-second social ad, or a 60-second product story with a call to action.

## The short version

- Show the product or the offer within the first 3 seconds, and land the hook within 6. Frame 0 is a real picture, never black and never a logo alone.
- Build it as problem → product → proof → call to action. Even when the problem comes first, the product shows by second 3.
- Say and show the brand early and often: on the label in the first shots, in the voice by second 5, big only on the end card.
- Show people using it: hands, faces, a real moment. A product spinning alone proves nothing.
- One message per ad. One offer, one call to action, said by the voice and shown on the end card at the same time.
- Hold the end card 2 to 3 seconds, still, inside the safe area. End the music on a bar under it.
- Captions on. Most people watch ads muted, so the words on screen have to carry the message.
- Be honest: no made-up reviews, no fake urgency, no claim the person can't back up.
- Use `fetch` "asset:<id>" to find the product shot among a video's shots and frames, and to place cuts in the voice-over's quiet stretches. Frames are seconds × the project's fps.

## The first 3 seconds

People decide in a second or two whether an ad is worth their time. On TikTok, most of the best-performing ads show the product or the key message within 3 seconds. On YouTube, a skippable ad can be skipped after 5, so the brand and the point come before then.

- Open on the product doing its job, the result, or the offer: the cold brew pouring over ice, the fixed bike rolling, "50% off this weekend".
- Have a face or hands in the first 5 seconds when you can. People look at people.
- Put the hook text on frame 0 and keep it to about six words (see references/hooks.md).
- No intro, no logo sting, no fade from black. A logo alone on frame 0 is the fastest way to lose people.

**Find the product shot.** `fetch` on each video gives its shots, numbered with start and end seconds, and a sheet of up to 12 frames labelled with their times. Look at the sheet for the frame where the product is clearest: label to camera, in focus, well lit. Then find the shot that holds that time and use it, starting 0.1 to 0.2 s after the shot begins. If no frame on the sheet shows the product clearly, ask which clip does, or ask for one more shot. Don't guess from file names when the frames are there.

## The shape: problem, product, proof, call to action

| Beat | What it does |
| --- | --- |
| Hook | The product, the result or the offer, in the first 3 s |
| Problem | The moment before: the tired morning, the flat tire, the messy desk. Short |
| Product | It arrives and is named. Said and shown |
| Proof | It working, in 3 to 6 concrete actions or benefits, 2 to 3 s each. Real people using it |
| Payoff | The best result once: the smile, the finished thing, a real customer's words |
| Call to action | One thing to do, said and shown, then the end card |

The proof is where most of an ad's time goes. Show, don't list: "steeped twelve hours" is a pour shot with the voice saying it, not a bullet list on screen.

## Lengths, second by second

Frames are at 30 fps. Multiply seconds by the project's fps for others.

**6 seconds: a bumper.** One message, no problem beat. YouTube bumpers run 6 seconds at most.

| Time | Frames | Beat |
| --- | --- | --- |
| 0–1.5 s | 0–45 | The product in action, brand visible |
| 1.5–4 s | 45–120 | One benefit or proof, one short line |
| 4–6 s | 120–180 | End card: name and call to action, 2 s |

**15 seconds.** The most common social ad.

| Time | Frames | Beat |
| --- | --- | --- |
| 0–3 s | 0–90 | Hook with the product or the problem in view; the product shows by 3 s |
| 3–6 s | 90–180 | The problem, or the moment it's needed |
| 6–11 s | 180–330 | Product and proof: 2 or 3 shots |
| 11–12 s | 330–360 | Payoff: the smile, the result |
| 12–15 s | 360–450 | Call to action and end card, 3 s |

**30 seconds.**

| Time | Frames | Beat |
| --- | --- | --- |
| 0–3 s | 0–90 | Hook |
| 3–8 s | 90–240 | The problem |
| 8–10 s | 240–300 | The reveal: product named |
| 10–22 s | 300–660 | Proof: 4 to 6 actions or benefits, 2 to 3 s each |
| 22–26 s | 660–780 | Payoff or a real customer |
| 26–30 s | 780–900 | Call to action and end card |

**60 seconds: a product story.**

| Time | Frames | Beat |
| --- | --- | --- |
| 0–5 s | 0–150 | Hook |
| 5–15 s | 150–450 | The problem or the story behind it |
| 15–20 s | 450–600 | The reveal |
| 20–45 s | 600–1350 | Proof or demo: the real task, step by step |
| 45–53 s | 1350–1590 | Payoff and a customer's words |
| 53–60 s | 1590–1800 | The claim in one line, the call to action, the end card (3 to 4 s) |

Cut-downs keep the hook and the end card and lose middle beats. A 15 cut from a 30 drops the problem to one shot and keeps two proofs, not six rushed ones.

## Brand early and often

- The product's label or logo faces the camera in the hook shot.
- The voice says the brand name by second 5, and again with the call to action.
- Supers and the end card use the space's brand kit fonts (`add_text` gives them) and the brand's colors.
- The logo is big once, on the end card. Leave out a logo parked in a corner the whole time; the platform already shows the account's name.
- Use the product's real name, the same way every time.

## Show people using it

- Hands opening, pouring, plugging in, riding. A face reacting.
- Real people: the owner, staff, customers who agreed to be filmed. Stock people aren't their customers, so don't present them as such.
- Shoot or pick the moment of use, not the moment after. The can cracking open beats the can sitting on a table.
- Keep the person's face in the safe area, clear of the app's buttons.

## The voice and the call to action

- One voice-over line per beat. Speech runs about 2.5 words a second, so a 15-second ad holds about 30 words, with the last 2 to 3 seconds for the call to action.
- You can't record a voice. Ask the person to record or upload one, or to give you the script so they can.
- Lay the voice first and cut the picture to it. `fetch` on the voice-over gives its quiet stretches, which are the gaps between lines. Cut pictures in those gaps or on a line's first word. Never move a speech cut to a music beat.
- The call to action is one thing: "Order at harborroasters.com", "Book your tune-up", "Download free". Said and shown at the same moment, in the same words.
- No voice? Then the end card and the supers carry it, and the music matters more.

## The end card

- Hold it 2 to 3 seconds; 3 to 4 in a 60-second ad. It's still: no pulse, no slow zoom.
- The brand name or logo, one call to action, and where: a site, a handle, a shop. Three lines at most.
- Inside the safe area, above the captions and clear of the platform's ad button at the bottom (see references/platforms.md). On YouTube, the skip button and ad label sit in the bottom corners.
- Start it on a bar of the music. `fetch` on the song gives the second each bar starts. Then fade the music over its last beat, so the song ends with the video.

## Captions and silent viewing

- Turn captions on for the voice-over and anyone speaking (`update_clip` with captions true). If the file has no saved captions, ask the person to press Auto captions.
- Watch it muted in your head: hook text, captions and the end card should tell the whole ad.
- Keep supers to a few words. Don't put the same words on screen as a super when the captions already show them.
- Music under a voice sits at about 0.2. See references/music-and-sound.md for fades and ducking.

## Honest ads

People trust a small brand's ad because it feels real. Keep it real.

- **No made-up reviews.** Only real customers' words, with their permission, quoted as they said them. Never write a testimonial into a text clip as if a customer said it.
- **No fake urgency.** "Only 3 left" and "Ends tonight" only when true, and with the real date. Ask before you add any deadline.
- **No claims you can't back.** "#1", "clinically proven", "best in town": ask for the source, or leave it out.
- **Show the real product.** Before and after from the same angle and with the same look. No look or filter that changes what the product is like.
- **Say when it's paid.** A sponsored video is disclosed when it's posted: the platform's paid-partnership label, or "#ad". That's the person's step; remind them.
- **Music they can use.** Stock music from `search_stock` comes under licences that allow use in a video that's sold; `add_media`'s answer gives any credit line, which goes in the description. A song they uploaded needs the right to use it in an ad.

## A worked example

Harbor Roasters wants a 15-second 9:16 ad for its new canned cold brew, at 30 fps: 450 frames. `list_assets` shows "cold-brew-pour" (a1, 24 s, 6 shots), "morning-commute" (a2, 18 s, 4 shots) and "vo-maya" (a3, 13.8 s), the owner reading the script she pasted:

> "Mornings are hard. Harbor Cold Brew. Twelve hours steeped, never bitter. Smooth enough to drink black, strong enough for Monday. Order at harborroasters.com."

`fetch` on a1 and a3 gives, in part:

```text
Picture: 6 shots, 15 a minute; the first runs 3.10s, the middle length is 3.85s.
  3. 8.60–12.10s (3.50s)
  5. 15.40–19.80s (4.40s)
  6. 19.80–24.00s (4.20s)
A sheet of 12 frames follows as a picture, each labelled with its time: 1.00s, 3.00s, 5.00s, … 23.00s.

Quiet stretches (pauses, dead air): 1.60–2.30s, 5.90–6.50s, 10.40–11.00s.
```

On a1's sheet, 9.00 s shows the can on the counter, label to camera (shot 3), 17.00 s the pour over ice (shot 5), and 21.00 s the can beside a full glass (shot 6). On a2's, the shots are a yawn at the bus stop, the can cracking open, a sip and a smile, and walking off.

The voice goes in at 1.4 s with in_seconds 0.2, so its quiet stretches put its lines at 1.5–2.8 s, 3.5–7.1 s, 7.7–11.6 s and 12.2–14.7 s on the timeline. The brand is said at 3.5 s.

| Time | Frames | Picture | Words |
| --- | --- | --- | --- |
| 0–2 s | 0–60 | a1 shot 3: the can, label to camera | Hook text "Cold brew, never bitter" |
| 2–3.5 s | 60–105 | a2 shot 1: the yawn | "Mornings are hard." |
| 3.5–5.5 s | 105–165 | a2 shot 2: the can cracks open | "Harbor Cold Brew." |
| 5.5–8 s | 165–240 | a1 shot 5: the pour over ice | "Twelve hours steeped, never bitter." |
| 8–12 s | 240–360 | a2 shot 3: a sip and a smile | "Smooth enough to drink black…" |
| 12–15 s | 360–450 | a1 shot 6: can and glass | End card; "Order at harborroasters.com." |

The calls, each with the version from the last result:

```text
add_media: {asset_id "a1", in_seconds 8.8, duration_seconds 2.0}, {asset_id "a2", in_seconds 1.0, duration_seconds 1.5}, {asset_id "a2", in_seconds 6.0, duration_seconds 2.0}, {asset_id "a1", in_seconds 15.6, duration_seconds 2.5}, {asset_id "a2", in_seconds 9.4, duration_seconds 4.0}, {asset_id "a1", in_seconds 20.0, duration_seconds 3.0}
add_media: {asset_id "a3", start_seconds 1.4, in_seconds 0.2, duration_seconds 13.4}
add_text: {text "Cold brew, never bitter", preset "title", start_seconds 0, duration_seconds 2}, {text "HARBOR COLD BREW", preset "title", start_seconds 12, duration_seconds 3}, {text "Order at harborroasters.com", preset "subtitle", start_seconds 12, duration_seconds 3}
search_stock: kind "music", query "warm acoustic morning"; then add_media with its stock_id, start_seconds 0, duration_seconds 15
```

A stock song just added isn't measured yet. Ask Maya to open the editor for a minute, then `fetch` it. Suppose it reads 100 BPM with bars at 0.20, 2.60, 5.00 s and on every 2.4 s. With in_seconds 0.2, bars land at 0, 2.4, 4.8, 7.2, 9.6 and 12.0 s on the timeline, so the end card starts on a bar. If they don't line up, remove the song and add it again with in_seconds set to a bar's time minus 12.0.

With the ids from the results (c1 to c6 the shots, c7 the voice, c8 to c10 the text, c11 the song), one `edit_timeline` batch places the text, turns on captions and sets the music:

```json
[
  {"op":"update_clip","clipId":"c8","patch":{"transform":{"y":0.3},"style":{"color":"#ffffff","backgroundColor":"#0f2a3d","backgroundOpacity":0.9,"backgroundPadding":0.3,"backgroundRadius":0.2}}},
  {"op":"update_clip","clipId":"c9","patch":{"transform":{"y":0.3},"style":{"letterSpacing":0.05}}},
  {"op":"update_clip","clipId":"c10","patch":{"transform":{"y":0.4}}},
  {"op":"update_clip","clipId":"c7","patch":{"captions":true}},
  {"op":"update_clip","clipId":"c11","patch":{"volume":0.2,"fadeOut":18}}
]
```

The hook and end card sit at y 0.3 and 0.4, clear of the captions near y 0.56 and inside the 9:16 box. The last line's caption would repeat the end card, so once the editor has made the voice's caption clip, trim it to end at frame 360 (see references/captions.md). The music's fadeOut is one beat at 100 BPM (18 frames), so it ends with the last frame. Every join is a hard cut.

For a 6-second bumper, make a new project with `create_project` and keep three beats: the pour with the can in frame (1.5 s), the sip and smile with "Never bitter" (2.5 s), and the end card (2 s).

Then tell Maya what you built, that the brand is shown at frame 0 and said at 3.5 s, and ask her to watch it once muted and once with sound.

## Common mistakes

- A logo, a slow intro or a fade from black before the product.
- Problem first with no product until second 8. Show a glimpse by second 3.
- Three messages in one ad. Pick one; make another ad for the rest.
- The product on a table the whole time, never in someone's hands.
- A call to action that's only spoken, or only shown, or different words in each.
- An end card that flashes for a second, or music that runs on past it.
- Cuts moved onto music beats in the middle of a spoken line.
- Supers that repeat what the captions already say.
- A testimonial, a deadline or a "#1" nobody can back up.
- Text in the bottom of a 9:16 frame, under the platform's ad button.

## Before you hand it back

- Read the project with `get_project`. The product is on screen by 3 s, the brand by 5 s, and the length is right.
- The call to action is said and shown at once, and the end card holds 2 to 3 s inside the safe area.
- Captions are on for every spoken line, and the ad makes sense muted.
- Nothing claims more than the person told you is true.
- Then run the last pass in references/final-check.md, and say what they should check by eye and ear.
