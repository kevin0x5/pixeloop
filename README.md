# Pixeloop · From code to video

[简体中文](./README.zh-CN.md) · [Examples](#examples) · [Install in DSH](#install) · [CLI and SDK](./REFERENCE.md)

**With Pixeloop, you get a video and the code that made it.** Start with an idea, a handful of photos, or a voice memo. Your AI assistant plans the shots and writes the animation code. Pixeloop can score the cut, sync sound effects to the action, and render the finished video on your computer. You can still edit any shot after export.

Pixeloop is open source and works with DeepSeek Harness (DSH), WorkBuddy, Claude Code, Cursor, Codex, and other AI tools.

<!-- source-film -->

[![Watch Pixeloop in action](./assets/pixeloop.jpg)](./assets/pixeloop.mp4)

**32 seconds · 1080p** · [Watch the demo (MP4)](./assets/pixeloop.mp4)

0:08 Fix a clipped title · 0:18 Zoom in with one line of code · 0:22 Sync music and sound effects

<!-- /source-film -->

*Code Every Pixel · Loop Until Perfect*

## What you can do with Pixeloop

- **Edit any shot, even after export.** The code controls camera moves, captions, and audio cues. Ask for a change in chat or tweak the code yourself.
- **Cut to your narration.** Bring your own photos, footage, recordings, and captions. Pixeloop can match photos to a transcript and time the cuts to your delivery.
- **Generate a soundtrack as you make the video.** Land a drum hit on a cut, add footsteps as someone walks into frame, or duck the music under a voiceover.
- **Catch mistakes as you go.** Pixeloop checks the picture and sound, fixes issues shot by shot, and reviews the full cut. For an independent review, a second AI can check selected frames and clips.
- **Export locally.** Rendering and downloading the finished video use no model credits.

You can also create **3D animations, still images, and instrumental music**.

## Examples

**Make a nature short from photos and a voiceover**

> Time these photos to my voiceover. When I mention pollen, zoom in on the yellow clumps on the bee’s hind legs. Hold for two seconds, then cut back to the wide shot.

**Score a café promo**

> Cut these three clips into a 15-second vertical ad. Start with just the sound of the grinder. Bring in a soft piano melody as the first drop hits the cup. Cut to the café sign on the last note.

**Explain a math puzzle with animation**

> Make a 20-second vertical video. Start with a square sheet of paper. Cut it into four equal squares and slide them apart. Keep the original edges blue and highlight the new edges in orange. Show why the total perimeter doubles even though the area stays the same.

**Update a concert promo**

> Change the showtime on the end card from 7:30 PM to 8:00 PM. Leave everything else as is.

<a id="install"></a>
## Install in DSH

1. Install [DeepSeek Harness Desktop](https://www.deepseek.com/en/download/). Open the app, set up your model, then quit the app completely. On macOS, press **⌘Q**.
2. Install [Node.js](https://nodejs.org/en/download) 22.18 or later with npm, [Chrome](https://www.google.com/chrome/) or Chromium, and [FFmpeg](https://ffmpeg.org/download.html) with `libx264` and `ffprobe`.
3. On GitHub, select **Code → Download ZIP**. Extract the ZIP to a folder you plan to keep. DSH loads the plugin directly from that folder.

Open a terminal in the folder that contains both `package.json` and `bin/pixeloop-cli.mjs`. You can skip `npm install`. Run this command to check that the rendering tools are ready.

```sh
node bin/pixeloop-cli.mjs doctor
```

Once you see `"ready": true`, install the plugin and verify that DSH can find it. You can install a speech model later if you need transcription.

```sh
npm run dsh:install
npm run dsh:check
```

Reopen DSH when you see `The desktop plugin points to this checkout.` or `桌面插件已连接此源码。`

## Make your first video

In the DSH sidebar, choose **New creation** (新创作), then **Video** (视频). Describe the video you want and send your message. To try Pixeloop without uploading anything, use the [math puzzle](#examples) above.

**Using your own media?** Choose **Add materials** (添加素材) and attach your photos, video clips, or recordings to the message. Leave the duration blank to use the full recording. If you have an SRT caption file, attach it too.

If the photos are out of order, tell Pixeloop which ones to show first or [set up local transcription](./REFERENCE.md#voice-pictures) to match them to your narration. Importing photos requires Python 3 and Pillow.

### Preview, edit, and download

- **Watch.** Open the project card in chat or select **Pixeloop** in the sidebar. Expand **Timeline** (时间线) and click a shot to jump to it.
- **Leave notes.** Click **Add comment** (加评论) or press **C** to pause on a frame. Type a note and press Enter. Keep watching and add as many notes as you need. Choose **Bring to chat** (带到对话) to review them together before sending.
- **Change direction mid-edit.** While Pixeloop is working, use **补充要求** in the chat progress bar or send your notes from the preview. The current operation finishes before Pixeloop picks up your changes.
- **Save.** If the MP4 is ready, choose **Download video** (下载视频). If you only have a preview, choose **Export video** (导出视频). Pixeloop renders the MP4 locally and downloads it automatically. Files that haven’t passed review are labeled **Preview** (预览版).

You can save stills as PNG, music as WAV, and 3D animations as MP4. If a shot includes a 3D model, choose **View model** (查看模型). Drag to rotate it and scroll to zoom.

### What uses model credits?

You can play a video, jump to any point on the timeline, export it, and download it without using model credits.

You may use credits when you ask the AI to create, edit, or review a video. Your model provider may receive source files or rendered frames. Online voice and image services may charge separately. [Security and privacy](./SECURITY.md)

## FAQ

<details>
<summary>How do I open the project folder in a terminal?</summary>

On macOS, press **⌘Space** and open Terminal. Type `cd` followed by a space, drag the unzipped folder containing `package.json` into the window, and press Return.

</details>

<details>
<summary>What if a setup check fails?</summary>

- **The terminal can’t find `node` or `npm`.** Install Node.js, reopen the terminal, and run `node -v` and `npm -v` to check the installation.
- **`doctor` reports `"ready": false`.** Look for tools marked both `"required": true` and `"ok": false`. Install those tools and run `doctor` again.
- **`doctor` reports `"ready": true` and `"full": false`.** You can continue. If you plan to import photos, make cutouts, or sample colors, check the `pillow` result. If it failed, set `PIXELOOP_PYTHON` to the path of a Python 3 interpreter with Pillow installed.
- **The installer can’t find DSH.** Open DSH once, then quit it. If you set `DSH_HOME`, make sure the app and the terminal use the same folder. If the installer can’t find the `dsh` command, set `PIXELOOP_DSH` to the full path of the command-line tool that came with the app.

</details>

<details>
<summary>Why is my library empty? Where do I start?</summary>

The **Pixeloop** sidebar entry opens your saved projects. To start a new one, choose **New creation** (新创作). The shortcuts disappear as you type. If you’ve already started writing, just mention Pixeloop in your message.

If Pixeloop is missing from the sidebar, see the [desktop guide (in Chinese)](./DESKTOP.md).

</details>

<details>
<summary>Why can’t I download my video?</summary>

If Pixeloop asks you to choose between takes, play the clips and pick the one you want to keep. If the render fails, run `node bin/pixeloop-cli.mjs doctor` to check your local tools.

</details>

<details>
<summary>How do I update, move, or uninstall the plugin?</summary>

Back up your projects and quit DSH first.

- **Update.** Update the code in the existing folder, run `npm run dsh:check`, and reopen DSH.
- **Move.** Run `npm run dsh:remove` in the original folder, move it, then [reinstall](#install) from the new location. If you’ve already deleted the original folder, remove the old entry from the DSH plugin manager before reinstalling.
- **Uninstall.** Run `npm run dsh:remove` in the plugin folder. This disconnects the plugin from DSH. Your source files and local projects stay on disk.

</details>

<details>
<summary>Can I use Pixeloop without DSH?</summary>

Yes. Once you’ve installed the rendering tools, run this command from the project folder.

```sh
node bin/pixeloop-cli.mjs studio --port 4381
```

Open [Pixeloop Studio](http://127.0.0.1:4381/) in your browser. To stop the server, press **Ctrl+C** in the terminal. Studio and DSH store projects in separate folders by default.

To create, inspect, or export projects from a script, see the [CLI and SDK guide](./REFERENCE.md).

</details>

[Desktop guide (in Chinese)](./DESKTOP.md) · [Templates](./TEMPLATES.md) · [Architecture](./ARCHITECTURE.md) · [Validation](./VALIDATION.md) · [Contributing](./CONTRIBUTING.md) · [Software and media](./NOTICE.md) · [MIT License](./LICENSE)
