# Manual checks

Some behavior cannot be covered by `pnpm test` because it needs a real Google sign-in and a real browser. These are the click-through lists to run after changing the editor or export.

## What to click to check the editor

The editor cannot be opened without a Google sign-in, so the tests cannot click through it. Do this once after a change to the editor, signed in on your own computer. It takes about ten minutes. Use an editor account, and a second account in another browser profile for lines 9, 10, 11 and 13.

1. Open a project from the dashboard. The editor fills the window, dark, with no site header. The top bar shows "Projects", the project's name and "Saved".
2. In the left panel click **Title**. A clip appears on Text 1 at the playhead and the preview shows "Your title". The status flips to "Saving…" and back to "Saved".
3. With the clip selected, type in **Text** in the inspector. The preview follows as you type. Change **Size** and **Color**. Click away: each change is saved once.
4. Drag the clip to the right. It snaps to whole seconds and a guide line shows. Drag its right edge to make it shorter.
5. Put the playhead in the middle of the clip and press `S`: it becomes two clips. Select the second and press `Delete`. Press `Cmd/Ctrl+Z`: it comes back. Press `Shift+Cmd/Ctrl+Z`: it goes again.
6. Click **Subtitle** with the playhead over the first clip. It lands on a new track, "Text 2", in the row just above Text 1: a new track goes just in front of the other tracks of its kind. Open that track's options: **Move down**, then **Move up**. Lock it, then hide it: its text leaves the preview.
7. Select a clip, press `Cmd/Ctrl+C`, move the playhead, press `Cmd/Ctrl+V`. A copy appears at the playhead and is selected.
8. Press `Space` to play and `K` to stop. Click a button such as **Safe zones**, then press `Space`: it plays, and the button is not pressed again. Try `L` twice (2×), `J`, the arrow keys, `Home` and `End`. Turn **Safe zones** off and on. With nothing selected, switch **Format** to Long 16:9: the canvas changes shape.
9. In the second profile open the same project and move a clip. Within about two seconds the first window shows the move and "<name> is editing…". Open **Activity** in the first window: both people's changes are listed. Click **Undo this change** on the other person's move: it moves back in both windows.
10. In the second profile select a clip. Within a few seconds the first window rings it on the timeline in a colour, outlines it on the preview with that person's name (when the playhead is over it), and shows their dot in the top bar. Click the dot: the playhead moves to that clip. Select a track in the second profile: its row gets a coloured bar and lines. Close the second window: the marks go within a few seconds. Switch it to another browser tab instead: they go within about a minute.
11. Change a clip's text in the first window, then change the same text in the second. In the first window press `Cmd/Ctrl+Z`. It says "Can't undo. This was changed afterwards." and the second person's text stays.
12. In the browser's developer tools set the network to Offline and move a clip. The status reads "Offline. Changes will save when you reconnect." Click **Projects**: the browser asks before leaving; stay on the page. Go back online: it reads "Saved". Reload: the move is still there.
13. On the Admin page open the second account's role. It offers Admin and Editor only: there is no view-only role.
14. Sign out in another tab, then move a clip in the editor. It says "You're signed out. Sign in again to save your changes." and the status reads "Signed out". Click **Sign in**: it opens in a new tab. Sign in there and come back to the editor: the status returns to "Saved" and the move is kept.
15. Press `?`. The list of shortcuts opens. Close it with `Escape`.
16. Make the window narrower than 1024 px. The editor is replaced by "The editor needs a wider window."
17. Add a title. Once the status reads "Saved", wait ten seconds, then click **Projects**: the project's card shows the title on its picture.
18. Select a video clip and open **Effects** (right of Activity): it shows Transitions and Keyframes, and Inspect no longer has Transitions. Click the Scale diamond in Inspect at two playhead times, then in Effects change the first keyframe's time to 1 s, its value to 120 % and its ease to Ease out: each change is one undo step and the preview follows. **Go to** moves the playhead to the keyframe; **Delete** and **Clear** remove them.

## What to click to check templates

Do this once after a change to templates. It takes about ten minutes.

1. On the dashboard, start a new project from each of the three starters. Each opens with its placeholders and titles in place.
2. In one, select an empty slot. The details panel says to drop a file from Media onto it. Drag a video from the Media tab onto the slot on the timeline: the dashed box is the slot's own span, the slot fills and keeps its place. Undo once and it is empty again.
3. Select another empty slot and click a video in Media: it fills. Drop a video shorter than the slot: a notice says there is a gap after it.
4. Mark two clips of a project as slots, choose **Save as template**, and save. Save again with the same name: it says the name is taken and offers **Replace it**. Choose it.
5. On the dashboard start a new project from that template. Its slots are empty and the other clips are in place.
6. Connect Claude. Ask it to list the templates, start a project from yours and fill the slots with media. It reports a gap when the footage is shorter than the slot.
7. Put an intro clip that is not a slot in a template, then try to delete that file in the Media tab. It is refused and names the template.
8. Export a project that still has an empty slot. The dialog says how many slots are still empty and names them.
9. Open the Templates page as a viewer. There is no Edit or Delete, and no sentence telling you to save one.

## What to click to check captions

Speech-to-text runs in a real browser, so it cannot be tested without one. Do this once after a change to captions. You need a video with clear English speech, about a minute long, a second video that has music and no speech, a still image, and about fifteen minutes. Steps 1 to 11 use one project (call it project A) and the speech video.

1. Open project A and add the speech video to the timeline. Open the **Captions** tab (fourth in the left panel). Select the clip and click **Auto captions**. A row says "Checking for saved captions…", then "Reading the sound…", then "Getting the speech model… 42%", then "Listening… 0:30 of 1:05". The first time, when the model takes more than two seconds to download, "A one-time download." shows under the model line. A **Cancel** button shows while it runs.
2. When it ends, a Captions track appears with a block for each line, the lines are listed in the tab, and the preview shows the words as they are spoken. Press Play and compare the words with the speech. Click a line's time in the tab and a block on the Captions track: the playhead jumps to that line.
3. Press undo once: the Captions track, the captions and the style all go together. Press redo: they all come back.
4. Move the clip later on the timeline, trim its start by a few seconds, then split it in the middle. In each case the captions stay with the speech and none show outside the clip.
5. Under **Style**, click each look: **Block**, **Karaoke** (the spoken word is highlighted), **One word** and **Bar**. The preview changes each time and the pressed button is shown. Change the font, size, text color, highlight color, position and Uppercase. Both color boxes show the whole value, such as `#ffffff`. Press undo after one change: that change goes, and redo brings it back.
6. In the tab, retype one caption line with fewer words, then one with more, and press Enter. The preview shows the new words, timed inside the old line. Retype another and press Escape: the old words come back. Press undo once: the last retyped line's old words return. Press redo to bring the new words back.
7. Click an empty part of the timeline so nothing is selected, and click **Auto captions** again. It finishes at once, and the lines you retyped in step 6 still read as you typed them.
8. Hide the Captions track with its eye: the captions leave the preview. Show it again: they return.
9. Click **Export** and export the project. Open the file: the captions are there in the same look, place and timing as the preview.
10. Select the first half of the split clip and click **Remove captions**: its captions go and it plays as before, while the second half keeps its captions (Remove captions applies to the selected clips only). With the first half still selected, click **Auto captions** again: its captions come back at once, with no model download, and your retyped lines are as you left them. Click **Transcribe again**: it listens to the file again and replaces its captions, retyped lines included.
11. With the first half still selected, click **Transcribe again** and click **Cancel** while it says "Listening…": the buttons work again and the captions are as they were.
12. Add the still image to project A's timeline and select only it: **Auto captions** is greyed out, and the line under it reads "Select a video or audio clip, or select nothing to caption every clip with sound." In a new project (project B), add the music-only video and click **Auto captions**: it says "No speech found in" the file's name, and the project is unchanged.
13. As a second person on another browser, in the same space, start a new project (project C) and add the same speech video from Media. Click **Auto captions** on it: it says "Checking for saved captions…", then "Using saved captions…", and no model download starts.

## What to click to check export

Export cannot be tested without a real browser and a real sign-in. Do this once after a change to export. It takes about five minutes.

1. Open a project. Add a **Title** and a **Subtitle**. Give the title the color `#ffd400`. Type `Žofia & Ángel 🤖` into the subtitle.
2. From the Media tab, add a video and an image. Split the video once, and crop the image in the details panel. Add a song to the audio track.
3. Click **Export** (or press `Cmd/Ctrl+E`). The dialog shows the size, 30 fps, the length, and "Up to about …".
4. Click **Export video** and choose where to save. It says it is reading the media, the frames count up, and it ends with "Saved" and the file's name.
5. Open the file. It plays to the end, its length matches the dialog, and it looks like the preview: same font, same line breaks, same colors, the same moment of each clip. The song and the video's own sound play as they do in the preview. Send it to a phone and play it there.
6. Make a clip one minute long, export again and click **Cancel** halfway. The dialog goes back to the choices. No new file is left where you saved; a file you chose to replace is unchanged.
7. Start one more export, switch to another tab until it should be done, and come back. It finished.

Before the team is told to use export, the owner runs this list once on a Windows laptop and once on a Chromebook the team uses.

## What to click to check moving a project between spaces

Moving copies media between two real Google Drives, so it needs a real browser and a real sign-in. Do this once after a change to moving. You need two spaces you can edit in that both have storage (your Personal space and a team will do), and about ten minutes.

1. In the first space, make a project with a video (with its small preview), an image and a song, and put all three on the timeline. Make a change or two, so there is something to undo.
2. On the dashboard, open the project's menu and choose **Move to…**. The dialog lists your other spaces. **Move** stays dimmed until you choose one.
3. Choose the other space and click **Move**. It says "Copying 0 of 6 files" (up to 6: the video, its preview and its picture, the image and its picture, and the song; fewer when some of those don't exist yet) and counts up, with a bar. Press Escape and click the close button: nothing happens. Try to close the tab: the browser asks first.
4. When it ends you land on the other space's dashboard. The project is there, opens, plays with its video, image and song, and shows its picture. It is gone from the first space.
5. In the editor, undo: changes made before the move are not undone. The video plays from its preview.
6. Move it back, the other way (team to personal, then personal to team). Do both directions once.
7. Move it again, and close the tab halfway through the copy (use a large video). Open the dashboard: the project is still in the first space and works. Choose **Move to…** again: it carries on and finishes, copying only what is left.
8. Start another move and click **Cancel** halfway. The dialog goes back to the choices, and the project is where it was.
9. Open the project in the editor in a second tab, then move it from the dashboard. The second tab says the project was moved and does not let you keep editing.
10. Pick a space with no storage: the dialog says so. As that space's admin it shows **Set up storage**; as an editor it says to ask an admin and has no link.
11. Start a project from a template and leave one of its slots empty. Give a video clip a **Zoom** transition in, then move the project to your other space. It moves, opens there with the slot still empty and the zoom in place, and exports: the empty slot is a black or silent gap, and the zoom plays as it does in the preview.

## What to click to check posting to YouTube

Posting needs a real YouTube channel and a real sign-in, so do this once after a change to posting. You need a space you are an admin of, on a server with the YouTube settings ([Posting to YouTube](setup.md#posting-to-youtube)), and a channel you don't mind test videos on.

1. Open the space's settings. There is a **Socials** tab. As an editor of the same space there is none.
2. Click **Connect a YouTube channel**. Google asks which account, then which channel, then for two permissions. Allow both. You land back on Socials with "YouTube channel connected." and the channel's name.
3. Connect again and untick the upload permission: it says EasyEdit needs it, and the channel shown is unchanged.
4. Open a project in that space and export it. The finished screen has **Post to YouTube**.
5. Click it. The title is the project's name and "Who can see it" is Private. For an upright project of three minutes or less it says the video will show as a Short.
6. Click **Post**. A bar shows the upload. Close the dialog and open it again: the upload is still going. When it ends there is an **Open on YouTube** link, and the video is on the channel, private, with your title.
7. Post again with a large export and click **Cancel** halfway: it goes back to the form, and no video appears on the channel.
8. Post again, and turn Wi-Fi off for ten seconds halfway. It carries on when the connection is back.
9. Back on Socials, **Recent posts** lists what you posted and what you stopped.
10. As an editor of the space (a second account), export and post: it works, to the same channel. As an editor there is still no Socials tab.
11. Connect the channel as a second admin of a team, then have that admin leave the team. The channel is gone from Socials.
12. **Disconnect**. The page says the channel is disconnected, the Export dialog no longer offers Post, and in your Google account (Security, Third-party access) EasyEdit no longer has YouTube access.

## What to click to check the Style page

A video is looked at in a real browser, and an agent reads the style through a real connection, so neither can be tested without them. Do this once after a change to the Style page or to how agents read a style. You need a team you can edit in, with storage set up, two videos in its media (one with clear English speech), a project or two, Claude connected to your account ([Connect an AI agent](ai-agents.md)), and about fifteen minutes.

1. Open the team's settings and click **Style** (or **Style** in the sidebar, under **Brand kit**). It says "Show AI agents how your videos look and feel." Under **Learn from your videos** it says "Nothing yet. Add one or two videos that feel most like you.", the fields under **Your style** are empty, and **Fill in from my videos** is grayed out with "Add a video, link or project above first, then we'll fill in what we can." under it.
2. Click **Add a video** and pick the speech video. Its card comes first in the list and reads "Looking at the shots…" with a percentage, then "Listening…", then "Saving…". The first time on this computer, Listening waits while the speech model downloads. When it ends, the card shows the video's picture and a line such as "38 s · 24 shots, about 1.6 s each · talks 170 words a minute". Reload the page: the card is the same, and the video is not looked at again.
3. Open **Add a video** again: the speech video says "In your style". Pick the second video. If another video is still being looked at, the new card says "Waiting its turn…" first.
4. Click **Paste a link**, paste the address of a YouTube video and click **Add link**. Its card shows the video's picture and title, with "YouTube" and the channel's name. Click the title: the video opens on YouTube in a new tab. Add a YouTube Shorts link too: its card says "YouTube Short".
5. Paste the address of an Instagram post or reel. Before you click anything it says "Instagram doesn't let other apps read posts. Download your video from Instagram and upload it here instead." **Upload a video instead** opens Add a video. Paste `https://example.com` and click **Add link**: it says "Paste a link to a YouTube, Vimeo or TikTok video."
6. Click **Pick past projects**, tick two projects and click **Add 2 projects**. Each gets a card such as "Project · 42 s · 18 shots, about 2.1 s each · 3 transitions".
7. Under **Your style**, type a sentence in **In a sentence or two**, then click **Fill in from my videos**. It says how many fields it filled in and from what ("from your videos, links and projects"), marks each of them "Filled in", and leaves your sentence as you typed it. Make the window phone-narrow: the sentence box grows to show all of it.
8. Change **Pace**, add one line under **Always** and one under **Never**, and click **Save**. It says "Saved." and "Last changed by <your name>, just now". Reload: everything is as you saved it.
9. Remove the Shorts link with the **×** on its card. It goes, and is still gone after a reload.
10. Open a project in this team and click the editor's **Brand kit** tab. At the bottom, the **Style** card shows your sentence, and **Edit style** goes back to the Style page.
11. Under **Try it**, click **Copy**. In a new chat on claude.ai, paste it ("Edit my latest project in the <team> style.") and send it. Before its first edit, Claude calls `get_editing_guide` with your team as `space` (open the tool call to see it), and its plan follows the style: the pace, the captions and what is under **Always** and **Never**.
12. Ask Claude "Show me the frames from my style videos." It calls `get_editing_guide` with topic `style` and your team, gets the strips as pictures, and can say what is in them: the caption looks, the framing and the colors.
13. Ask Claude to add "no zoom transitions" under Never. It tells you what it will save and waits for a yes, then calls `save_style`. Reload the Style page: **Never** has the new line, and it says "Last changed by Claude (for <your name>)" and how long ago.
14. Open the **AI agents** page. Under **Video skills**, the two Claude Code commands are shown whole, and wrap onto more lines in a phone-narrow window. Click **Download easyedit-video.zip**. Unzipped, it holds an `easyedit-video` folder with `SKILL.md` and a `references` folder of 14 files. Open `/skills/easyedit-video.zip` in a private window: it downloads there too, with no sign-in.
15. On a server with posting to YouTube set up, and the team's channel connected in **Socials**: click **From your YouTube channel**. It lists the channel's newest public videos. Click **Add** on one: its card says "Your YouTube channel". Then **Disconnect** the channel in Socials and come back to Style: that card is gone, and the YouTube link from step 4 is still there.

## Checking an exported file

`pnpm check:export` reads a finished file with ffmpeg (`brew install ffmpeg`) and checks what a player needs: H.264, the right size, the exact frame rate and length, keyframes, the sound track. It can also compare frames of the video with frames the editor saved.

1. In the editor, put the playhead on the first frame, open **Export** and click **Save frame as image**. Do the same on a frame in the middle and on the last frame. Use the same size you exported.
2. Run, with your own file names:

   `pnpm check:export "Test reel.mp4" --size 1080x1920 --fps 30 --still "Test reel frame 000000.png" --still "Test reel frame 000045.png" --still "Test reel frame 000089.png"`

   For a frame with video or a picture in it, or with a placeholder where media is missing ("Media removed" and the like), pass it with `--media-still` instead of `--still`.

   Add `--no-audio` when the done screen said "This file has no sound track."; otherwise add `--sound` when the project has sound, or `--silent` when it has none. `--onset 45` checks that the first sound starts on frame 45, to within one AAC frame.

Every line should say PASS. A FAIL on a frame line means the video does not match what the editor drew. This check is run by hand; it is not part of `pnpm test`.

## What to click to check the picture an AI agent sees

The sheet is drawn by a real browser from real footage and read by an agent over a real connection, so the tests only cover each half with stand-ins. Do this once after a change to how the sheet is drawn, stored or read. You need a project with a few clips of your own footage and some text, in a space where you can edit, and Claude connected to your account. Keep the editor and the chat side by side in two windows: an editor tab in the background does not check for changes, so it draws nothing new until you come back to it. It takes about five minutes.

1. Open the project in the editor and leave it alone for ten seconds. Then open `/api/projects/<the project's id>/preview-sheet` in another tab (the id is the last part of the editor's address). It shows one picture: a grid of up to twelve small frames of the project in time order, three to a row for a wide project and four for a tall one, each with its time printed in the black strip under it. Footage, text, looks and effects are drawn as the preview draws them.
2. In a chat with Claude, ask "Read my project <name> and tell me what its last line says." The last line of `get_project` starts with "Picture: a sheet of frames drawn at this version."
3. Ask "Now look at it." Claude calls `get_project` with `cursor` 1000000000 and gets the same picture. It can say what is in the frames, and it lists each frame's time.
4. With the editor still showing, ask Claude to change some text in the project, wait ten seconds, and ask it to look again. The picture shows the new text, and its first lines name the new version and say the sheet shows the project as it is now.
5. Press **B** in the editor to drop a marker somewhere between two frames of the sheet, wait ten seconds and reload the picture's tab: one frame is now at the marker's time. Ask Claude to look: that frame's line ends "at a marker".
6. Put another tab in front of the editor, ask Claude to make one more change and then to look. It still gets the last picture, and it says the project has changed since, that a new sheet is drawn only while the editor is showing on someone's screen, and gives the editor's link. Asked again a minute after the change, it says no editor showing the project has heard of it and asks you to bring the editor to the front. Bring the editor back to the front, wait ten seconds and ask again: the picture is the new one.
7. With the browser's Network panel open, play the project for a while, drag a clip back and forth, and type in a text box: no request to `preview-sheet` is made while you do any of these. About six seconds after you stop and the change is saved, one is.
8. Ask Claude to create a new project and to look at it straight away, before anyone opens it: it says there is no picture yet and gives the editor's link.

## What to click to check designed and animated titles

The look of a gradient, a glow and a letter build was measured in headless Edge with Arial, never in the editor with the app's own fonts. Do this once after a change to how text is drawn. You need a project with a video under a text clip.

1. Select the text and open **Inspect → Text**. Turn on **Gradient**: **To color** and **Angle** appear, the fill runs from Color to a darker shade top to bottom, and an **Angle** of 0 runs it left to right.
2. Turn on **Glow**: a soft light in the text's own color appears round the letters at a quarter of the font size. Raise **Glow strength** to 300%: it is hot, and the letters' edges stay clean.
3. Type a long title and turn **Wrap lines** off: it stays on one line however wide, and the hint says to press Enter for a new line. Set **Letter spacing** to 40%: the letters spread with no typed spaces.
4. Set the text's opacity to 50% with an outline on: the letters and the outline fade as one picture, with no outline showing through the letters.
5. Open the **Effects** tab. Set In to **Custom** and **Animate** to **Letter**: play it, and the letters arrive one after another from half a font size below. Change **Order** to **Middle out** and **Overlap** to 0%: the middle letters come first, one at a time.
6. Turn on **Shine**: a band of light crosses the letters once, starting as the way in ends. It lights only the letters, not the glow or the outline.
7. Click the keyframe diamond beside **Letter spacing**, move the playhead and type a wider spacing: the title opens out as it plays, from its middle, and never breaks onto another line half way.
8. Export the project and play the file: every look above is in it as in the preview.

## What to click to check glow, blurs, colors and film looks

These are drawn on the graphics card and were checked on one Apple card in headless Edge, on still pictures only. Do this once after a change to the finishing shader or the grade, with a project of real moving footage.

1. Select a video and open **Inspect → Stylize**. Type **Glow** 50: **Spread**, **Threshold** and a hint appear, and the picture hazes over. Set **Threshold** to 70: only the highlights bloom.
2. Set **Directional blur** to 80: **Direction** appears and the picture smears sideways; 90° smears it up and down. Set **Zoom blur** to 50: the edges streak towards the middle, and the middle stays sharp.
3. Put a glow on an adjustment layer over two clips: both bloom, and a title above the layer does not.
4. Open **Color → Wheels, curves and LUT**. Pick each **Film look** in turn: each changes the picture in one step, with one undo, and the line under the menu says what it does. Move a wheel: the menu says **Custom**. Pick **None**: the grade goes back to plain.
5. Under **Colors**, pick **Blues** and set **Hue** −30, **Saturation** 40: the sky turns and deepens, gray walls and white shirts stay as they were, and the swatch shows a dot.
6. Play the clip: the colors and the glow hold still on noisy shadows, with no flicker.
7. Export the project and play the file: the glow, the blurs, the colors and the film look are in it as in the preview.

## What to click to check lights

The lights were drawn by the real compositor in headless Edge, but no person has looked at them in the editor or over real footage. Do this once after a change to how lights are drawn or added.

1. Open the **Built-in** tab. Under **Lights**, each of the six tiles shows its light over its name; **More lights** shows Sparks and Snow.
2. Click **Lens flare**: a flare is added at the playhead for 5 seconds on the front video or overlay track (or a new one in front of the pictures), selected, as a Screen. Titles above it are not covered.
3. Drag the flare's box on the preview: the source moves and the rings swing across the frame. Drag a handle: the glare grows, and the source stays put.
4. In **Inspect → Light**, change **Kind** to Light leak: it fills the frame from the left edge in its own warm colors, and has no box. Set **Direction** to 180°: it comes in from the right. Press **Shuffle**: the patches are scattered another way.
5. Add **Dust**, **Embers**, **Snow** and **Bokeh** one at a time and play each: they move smoothly, and scrubbing back and forth shows the same picture at the same frame.
6. Give a light a fade in and out in the **Effects** tab: Crossfade is not offered.
7. Export the project: each light is in the file as in the preview.

## What to click to check motion blur and transitions

Motion blur and the new transitions were measured in headless Edge, not looked at in the editor. Do this once after a change to how clips are moved or joined.

1. Key a video's X from off the frame to the middle over 8 frames, and set **Inspect → Position → Motion blur** to 50%: while it moves it is smeared along its way, and at rest it is sharp. A clip that does not move looks the same with or without it.
2. On two videos that touch on one track, set the second's In to **Wipe**: the second is uncovered over the first by an edge travelling left, with a soft edge of 15%. Set **In softness** to 0: the edge is hard.
3. Change it to **Iris**, **Blur** and **Push** in turn: each goes from the first clip's picture to the second's, and the first plays on underneath (blurring out under Blur, sliding out under Push).
4. Move the second clip one frame later, leaving a gap: the same kinds bring it in over black, and Push is a slide in.
5. Set In to **Custom** and change **Starts from** (Scale 80%, Opacity 0%): the clip grows in from there. Pick **Custom curve** in **In ease** and drag a handle: the move overshoots and settles.
6. Try **Spin** and **Flash**: Spin turns half a turn as it fades in; Flash brightens to white and back.
7. Export the project: every transition and the motion blur are in the file as in the preview.

## What to click to check tilt and the camera

Both are drawn on the graphics card; the camera's boxes and drags on the preview were checked by tests only. Do this once after a change to how clips are tilted, or to the camera.

1. Select a title and open **Inspect → Position → Tilt**. Set **Lean back** to 60: the title lies back like a floor, its top further away. **Perspective** appears; at 0.3 the look is a strong wide lens, at 5 nearly flat. The hint says the box on the preview stays flat.
2. Key **Turn** from −80 at the clip's start to 0 half a second in: the title swings in like a door.
3. Open the **Built-in** tab and click **Camera** under Layers: a camera is added at the playhead in front of the pictures, under the titles.
4. In **Inspect → Camera**, key **Zoom** from 100% to 140% over the camera's length: the pictures under it push in and the title stays still.
5. Give one picture **Depth** 50% and another 150% (Position, shown now that a camera is in front): during the push the near one moves more than the far one.
6. Drag a picture on the preview while the camera is zoomed in: its box sits on the picture where it is drawn, and it moves as far as the pointer.
7. Set **Shake** to 30%: the pictures move a little as if hand-held; scrubbing shows the same shake at the same frame.
8. Export the project: the tilt and the camera move are in the file as in the preview.

## What to click to check speed ramps and smooth slow motion

The export's picture and sound along a ramp were measured in headless Edge; no ear has heard a ramp in the preview. Do this once after a change to speed, with real footage that has sound.

1. Select a video and set **Inspect → Speed** to 50%. **Smooth slow motion** appears; turn it on and play: the slowed movement is even, with a faint double image on fast movement. On footage shot at 60 frames a second, a second hint says the export uses the original file.
2. Pick **Fast, slow, fast** in **Speed ramp** and press **Apply ramp**: the clip stays one clip, gets three speed keyframes, is as long as its footage lasts along the ramp, and later clips move to fit.
3. Put the playhead in the slow part: the Speed field shows the speed there and says how many times slower. Type another speed: it becomes a keyframe there.
4. Open the **Effects** tab: a Speed group lists the keyframes with their times, speeds and eases. Play the clip with sound: the voice follows the ramp and keeps its pitch, with no crackle or clicks at the changes.
5. **Reverse** is greyed out while the speed is keyed. Press **Remove ramp**: the clip gets its own speed back and its length fits its footage.
6. Export the project: the ramp's picture and sound are in the file as in the preview.

## What to click to check the built-in sounds and the mix

The sounds were measured in tests and in headless Edge's audio engine; nobody has judged them by ear on speakers, headphones and a phone. Do this once after a change to the kit or the sound chain, with headphones and then a phone's speaker.

1. Open the **Built-in** tab. Under **Sounds**, play a sound from each group: each plays once, and its row's button reads Stop while it plays.
2. Click **Impact, hard**: it is added at the playhead on an audio track with room, selected, with its waveform.
3. Right-click a clip that starts a little way into the project and choose **Add whoosh here**: the whoosh passes on the cut. **Add riser here** builds and reaches its top on the cut. A clip at the very start offers only the impact.
4. Drag a whoosh along the timeline near a cut: its pass snaps to the cut.
5. Select the impact and set **Echo** to 40% and **Echo time** to 0.25 s: the hit repeats after the clip ends, over the next clip on its track. Give it a fade out: the ring goes.
6. Set **Reverb** 30% on a voice: it sounds in a room. Set **Stereo width** to −100% on music: it plays as one channel.
7. Click an empty part of the timeline and set **Mix volume** to 50%: everything is quieter together while you drag.
8. Export the project and play the file on a phone: every sound is in it, and sfx:impact-deep alone is barely heard there.

## What to click to check Follow and masks that follow

Following reads real footage in the browser, so the tests only use made-up frames. Do this once after a change to Follow, Stabilize, Reframe or mask following, with a video of something that moves.

1. Put a text over a moving thing at the playhead and press **Follow what is under it**: a progress line and **Cancel** show, then the text stays on the thing. Turn on **Also follow size and turn** and run it again on a thing that comes closer: the text grows and turns with it.
2. Press **Stick to the background** with **Amount** 100% on a text over a panning shot: the text moves with the background. At 50% it lags like something far off.
3. Start Stabilize on the video and press **Cancel**: nothing changes and nothing is said. Select another clip and come back while a job runs: the section shows its progress again.
4. On an adjustment layer over the video, turn on the **Mask**, put its middle on a face and press **Follow what is under it** in the Mask section: the mask's middle stays on the face, and Mask X and Mask Y get keyframes in the Effects tab.
5. Click the diamond beside **Mask width**, move the playhead and type another width: the mask grows as the clip plays.

## What to click to check what agents are told

The guide and the skill are checked by tests for what they name and for every example op, but no agent has read them yet. Do this once after a change to the guide or the skill, in a chat with Claude, on a project in the editor showing beside the chat.

1. Ask "Make a trailer title that says COMING SOON." Claude reads the guide and adds a text with `letterSpacing` and `wrap` false, not a title typed with spaces between its letters. A glow comes with a glow size.
2. Ask "Put a whoosh on the cut at 0:04 and an impact on the title." It uses sfx: ids with no stock search, starts the whoosh a few frames before the cut and the impact on the title's first frame.
3. Ask "Give it a film look." It reads the color-and-looks topic and sends one of its film look patches whole, and the Film look menu then names the look.
4. Ask "Slow the last shot down to half speed and keep all of it." It sets speed 0.5 and makes the clip twice as long.
5. Ask "Look at it." It calls `get_project` with cursor 1000000000 and describes the frames it got; with the editor in a background tab it says the sheet is behind and asks you to bring the editor forward, once.
6. Open **Activity**: each of Claude's changes says what it set ("Changed text: letter spacing and line wrap", "Changed a video clip: film look").
