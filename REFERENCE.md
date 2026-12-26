# Pixeloop · CLI and SDK guide

[Get started](./README.md) · [简体中文](./REFERENCE.zh-CN.md)

## Run the standalone studio without DSH

Use **Node.js 22.18 or later**. From a source checkout:

```sh
pixeloop() { node bin/pixeloop-cli.mjs "$@"; }
export PIXELOOP_DATA="$PWD/.pixeloop"
mkdir -p ./outputs
pixeloop doctor
pixeloop studio --port 4381
```

Open `http://127.0.0.1:4381/`. Stop the server with Ctrl+C. Standalone Studio does not run the desktop agent queue. If the installed package binary is on your PATH, use `pixeloop` directly. Run `pixeloop help` for the command list.

- Chrome/Chromium renders frames, stills and PDFs. FFmpeg and FFprobe handle encoding, mixing and media checks. The default MP4 export requires `libx264`. Run `node bin/pixeloop-cli.mjs doctor` to test the default encoder on one frame in memory. The test runs only during diagnostics. Review the [component licenses](./NOTICE.md#runtime-components) before distributing binaries or container images. Set `PIXELOOP_CHROMIUM`, `PIXELOOP_FFMPEG` or `PIXELOOP_FFPROBE` if needed. Install fonts for the languages you use.
- Studio scores and editable SVG posters use local JavaScript. ZIP exports work with either Python 3 or the `zip` command. Outlined SVG requires macOS CoreText, command line tools and fonts with outline glyphs. Some other workflows use Python 3, NumPy or Pillow (`PIXELOOP_PYTHON`). `doctor` does not exercise every optional feature.
- CLI, SDK and standalone default to `~/.pixeloop`; DSH has a separate default. Use the same `PIXELOOP_DATA` or `--data` directory to share projects. Layout, instrumental synthesis and rendering can run locally. External models, online speech and configured image services can send requests off device and incur charges.

The desktop plugin, CLI and SDK share the same tool defaults. Set `PIXELOOP_PYTHON` to choose Python. On macOS the default is the bundled DSH interpreter when present, then `python3`. Paths passed to `openStudio` take precedence. Call `studio.doctor()` to check that session.

## Create and edit

These commands use a macOS or Linux shell. Stop the studio with Ctrl+C first and keep the shell function and data directory from above. `project_id` reads the ID from each JSON result. CLI commands use the current revision. With the SDK and APIs, keep the updated `revision` and `versionId` after every edit.

```sh
project_id() { node -pe 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).projectId'; }
film=$(pixeloop creative film --title "Tidal paths" --brief "Sunrise on the coast" --duration 6 --fps 24 --with-music | project_id)
pixeloop read-creative "$film"
pixeloop inspect "$film" --scale 1
pixeloop render "$film" --audio required --quality standard --out ./outputs/film.mp4
pixeloop image "$film" --at 1 --format png --scale 2 --out ./outputs/frame.png
pixeloop export "$film" --kind poster-svg --out ./outputs/cover.svg

poster=$(pixeloop creative poster --title "Coast" --brief "Spring exhibition" --style linen --aspect A4 | project_id)
pixeloop update-creative "$poster" --brief "Opening Saturday" --accent '#245e65'
pixeloop export "$poster" --kind poster-svg --out ./outputs/poster.svg
pixeloop design-pack "$poster" --channels A4,16:10,2:1 --scale 1 --out ./outputs/pack

music=$(pixeloop creative music --title "Tide" --mood lofi --duration 12 | project_id)
pixeloop export "$music" --kind music-wav --out ./outputs/music.wav
pixeloop export "$music" --kind stems-zip --out ./outputs/stems.zip
```

`creative film` makes a structured first cut in fast mode. `create` starts a blank project for scene or HTML authoring. In custom HTML, implement `window.pixeloopFrame(seconds)` to redraw the requested time using local assets and `window.pixeloopKit` helpers. Inspect representative frames and play the actual output before delivery.

Film and music projects can run for 1–180 seconds. Use an integer frame rate from 12 to 120 fps for film. Durations round to whole frames. Films support `16:9`, `9:16` and `4:5`. With the six-second film from the previous step, read the first shot ID, move its title up and enlarge it, then split the shot at frame 30.

```sh
scene_id=$(node --input-type=module - "$film" <<'JS'
import { openStudio } from 'dsh-pixeloop/sdk';
const studio = openStudio();
try {
  const film = await studio.read({ projectId: process.argv[2] });
  console.log(film.scenes[0].id);
} finally {
  await studio.close();
}
JS
)
pixeloop scene "$film" --scene "$scene_id" --patch '{"adjustments":{"title":{"y":-4,"scale":1.1}}}'
pixeloop scene "$film" --scene "$scene_id" --action split --split-frame 30
```

The split frame is relative to the shot. Leave at least one second on each side. A split keeps the soundtrack and cue times. Rotating 3D sculptures and models continue from the same angle across the cut. Voice, timed media and linked motion such as a bounce may prevent splitting. Use `--move -1` or `--move 1` for adjacent moves. `style` applies to structured films and posters. For posters, `brief` is the subtitle (up to 240 characters). Styles include `watercolor`, `woodblock`, `radar`, `cinema35`, `graphite` and `linen`. Run `pixeloop help` for the current poster styles and music moods.

### Film typefaces

Try “Use a serif title and sans-serif captions” or “标题用宋体，字幕用黑体”. To revise just the title, say “标题换成楷体”. This keeps the subtitles, original sound and shot timing intact. “标题恢复默认字体” restores the layout's original title face.

Chinese choices include Hei, Song, FangSong, Kai, rounded and handwritten lettering. Unspecified titles can follow the genre, such as a children's picture book, classical poem or documentary. Fonts resolve locally through fallback stacks. The actual glyphs can vary across devices.

For code, set `typefaces` in `composition.json` with any of `title`, `caption` and `body`. Valid values are `sans`, `serif`, `fangsong`, `kai`, `rounded` and `hand`. Use the resolved family strings in `window.pixeloopKit.fonts`. Mark titles with `h1` or `data-pixeloop-title` and subtitles with `data-pixeloop-caption`. Lettering embedded in images or converted to paths stays unchanged.

## Start from a process or subtitles

Describe which steps happen together, where they meet and which step a retry returns to. For example, “Process, submit, check, loop back to submit” returns to the original location. Short, explicit flows support up to eight nodes. Longer or ambiguous briefs use regular storyboarding.

Import a UTF-8 `.srt` file in the studio or pass the subtitle text as `content` to `pixeloop_import_external` with `kind: "subtitles"`. Use up to 120 ordered, non-overlapping cues in three minutes. The project preserves millisecond timings and pauses, displays captions at 30 fps and groups related lines into shots. Importing subtitles adds no voice track.

In a custom scene, record a rig with `const take = K.motionTake({rig})`. Pass `take.edit([{from: 0, to: 2, seconds: 4}])` as the `rig` in `K.actionStage` to play the first two seconds at half speed. Swap `from` and `to` to reverse the action. Changing the camera preserves the world and event timings.

When painting a shot, pass the bounds of the entire movement to `p.compose(bounds, view => { /* draw */ }, {space:"auto"})`. The camera reserves space for a short heading within the caption-safe area. Use `view.title?.("Arrival")` inside the callback. If the subject needs the full frame, `view.copy` is null and the heading is omitted. Use `K.light.ground` for a contact shadow and `K.light.round` or `K.light.surface` for the object above it.

### Product and data demonstrations

Try this Chinese prompt for a 16-second search demo. The response times and free trial are fictional. Before publishing, replace them with your own measurements and offer.

> 输入「雨衣」后，同时按关键词和语义搜索。把结果合到一起，去掉重复项，再排序。展示耗时从 320 ms 降到 80 ms 的变化。片尾写「免费试用」。

Keep units consistent and include both values. The built-in comparison draws up to three nonnegative pairs with a separate scale for each pair. Stored values remain editable strings. The batch illustration represents two to six inputs, one duplicate and up to three fields. It uses marks instead of inventing invoice amounts. Supply real screenshots for an actual product walkthrough.

`K.actionRig` supports a destination key such as `{t:2,mode:"dock",attach:"base",x:12,y:0,z:0,angle:0}`. The socket position and angle are local to the receiving track. Use a `zone` constraint to check that the complete bounding sphere reaches a target and `separate` to test that two spheres stay apart. These checks sample paths and key times. They do not certify arbitrary mesh geometry.

For two imported recordings, `pixeloop_audio_anchors` accepts `comparison: {path, from:0, afterFrom:0, duration:8}`. Both offsets are in seconds. The optional comparison returns a report for the aligned segment instead of onset markers. It flags silence and near uniform gain changes in an 8 kHz mono analysis. Check the original audio by ear for clarity and artifacts.

### Motion, music and title placement

- For a rolling ball, falling blocks or a stack losing its support, describe the action first. “A brass ball rolls down a ramp and knocks over six dominoes” works as a complete shot. The automatic side view supports one row of 3–9 dominoes or a stack of 3–5 blocks. For other arrangements use the code below.
- For a planar collision, try `const rig = K.contactRig({duration:2, bodies:{a:{x:0,y:0,radius:1,vx:4},b:{x:6,y:0,radius:1}}})`. At one second the discs touch. Read `rig.at(t)` and `rig.events` or pass the rig to `K.actionStage` for framing and sound cues. Supports 1–32 discs, fixed posts and optional `bounds:[left,top,width,height]`.
- With `K = window.pixeloopKit`, set up a free rigid-body shot once, outside the drawing callback.

```js
const rig = K.rigidRig({
  duration: 3, gravity: 980,
  bodies: {
    deck: { x: 480, y: 500, width: 960, height: 40, fixed: true },
    ball: { x: 180, y: 190, radius: 32, vx: 330, material: 'metal' },
    tile: { x: 530, y: 415, width: 30, height: 130, material: 'wood' }
  }
})
```

Use consistent units. Here the scene uses pixels, seconds and clockwise radians with positive y down. The default gravity is 9.81 units per second squared. Use a scalar or `[gx, gy]`. Each body has a center and either a radius or full width and height. You can set `mass`, `angle`, `spin`, `vx`, `vy` and `fixed`. Set `friction`, `rolling` and `restitution` from 0 to 1 globally or per body. Sliding and rolling use the geometric mean of the pair. Rebound uses the larger coefficient. Keep bodies separate or just touching at the start. Allow up to 24 bodies and 30 seconds per take.

Pass the rig to `K.actionStage` and draw the poses in `view.world`, including each angle. For a custom view sample `rig.at(t)`. Read `rig.events` for impact time, partners, point, approach speed and impulse. Stationary loads stay quiet. This solver moves circles and boxes in one plane. Use a separate solver and `K.motionTake` for full 3D collisions.

- Use `K.audio.pulse(t)` for an attack and decay signal from the mix at absolute film time in seconds. Silence returns zero. A structured 3D shot can use `stage3d.pulse: true`.
- Add `data-pixeloop-safe-title` to an unmasked HTML heading for a small position or size correction at draw time. Leave it off deliberate entrances and reveals. Canvas and WebGL text need their own layout.

Use `intent` to search `pixeloop_shot_recipes` and `sequence` to insert up to 12 shots in one edit. After a full review passes, the project may store intent, scale, motion category and recognized shot type in `shot-patterns.json` for local recommendations. This record excludes copy and media. Deleting the project removes it.

## Choose an output

**Frame vs poster.** `image --at` captures a frame in seconds without encoding MP4. `export --kind poster` extracts a JPEG from a completed same-version MP4. `poster-svg` on a film lays out a new 3:4 graphic from the opening text and brand; it does not trace a frame. On a poster it uses the saved artwork. `poster-outline` converts text to fixed paths. To make a film from a poster brief, reuse the desired fields in a new `creative film` request with a film aspect ratio. This does not animate or link the original project.

**Stills.** `image`, `carousel`, `pdf` and `audit-image` accept `source` or `16:9`, `3:4`, `4:5`, `1:1`, `9:16`, `2:1`, `16:10`, `A4`. `design-pack` takes a list of presets. `A4` uses a 1240×1754 CSS-pixel design canvas; `pdf --aspect A4` targets 210×297 mm independently of raster scale. Raster scale is 1–3. Transparency needs PNG/WebP and artwork with actual transparency. PDF can contain raster graphics; check image resolution and fonts before printing.

**Music.** Creative films include a score by default; use `--no-music` or `withMusic:false` to omit it. `synth` replaces music by default; `--no-attach` generates versioned material without replacing the timeline mix. `--cues '[{"at":0.5,"kind":"chime"}]'` schedules foley; `--cues '[]'` requests none. For films, `music-wav` delivers the instrumental score. A music project that explicitly requests ambience includes it in both playback and the WAV download. `stems-zip` includes `music.wav`, melody, arp, pad, bass and drums WAVs, `music.mid`, `plan.json` and `foley.wav` when generated. Imported audio is not separated into stems. `audio` extracts M4A from an MP4 with sound.

<a id="spoken-short"></a>
**Narrate with your own voice.** Select Video → Add materials and pick the photos and spoken takes together. Open the voice duration badge to listen, reorder or remove takes. Leave duration open to follow the full recording. If a chosen duration is too short, use the recording length in that menu. Pixeloop uses pauses to suggest cuts and keeps the original voice when you change the pictures or score. Include an SRT file for timed captions.

Use WAV, MP3, M4A, AAC, OGG, FLAC or Opus. Each file can be up to 50 MB, with up to three minutes of speech in total. Add music separately. Original speech plays locally without an extra voice pack.

Open the material count to check thumbnails and dimensions or remove a photo. On macOS, HEIC and HEIF photos are converted to JPEG copies. The originals stay intact. With a recording and one SRT file, automatic duration covers both through the later end time.

**Match pictures to the explanation.** Add pictures, speech and one SRT file together. Pixeloop uses the time codes and pauses to arrange a first cut. Filenames, visible text and repeated shapes provide clues about which picture belongs with each line. For example, a line about three orange squares can trigger a count on the corresponding picture. Say “keep upload order” to lock the sequence or “no zoom” to keep the full frame.

- Timed captions appear on screen. A plain TXT or Markdown transcript supplies approximate sentence timing for matching. With voice alone, Pixeloop uses pauses and emphasis by default. When the content is uncertain, the draft may retain the upload order.
- Clear, unique labels can guide the camera across a diagram or bring back a previous image when the explanation returns to it. A similar sound alone cannot trigger a label or annotation.
- When you mix photos with footage, a photo can cover time beyond a short clip. For MP4, MOV or WebM, say “use my footage” to select visual excerpts from sampled frames. Clip audio stays out of the mix. A reference clip stays available for inspection. Automatic analysis handles up to 32 visuals including up to six clips. If the clips are too short to cover the narration, keep the entire recording and continue arranging the footage.
- On macOS the optional system text reader uses the command line tools. Elsewhere it can use a locally installed Tesseract. Timing and geometry still work without OCR.

**Several photos of the same subject.** On a Mac with local recognition, try “Show the dog in the wide shot, then the close-up, then return to the wide shot.” Spoken or written cues about subject, position and color help distinguish photos. Near duplicates favor the sharper shot. To keep them all, ask for “Every photo in upload order, no cropping.” Check the preview when subjects are small or backgrounds are similar.

**Long captions.** Untimed scene captions without a linked voice can split into short phrases when there is time to read each page. Flexible shots with more information get more time. Supplied subtitle timings and recordings stay in sync. A short reading window produces an advisory.

<a id="voice-pictures"></a>

**Just a recording and shuffled photos.** Choose Video → Add materials, select the photos and spoken recording together and ask “Arrange these photos to follow my recording in a vertical explainer.” Leave duration open to keep the whole recording. Say “keep the upload order” to lock it, or “skip transcription” to leave speech recognition off.

**Set an order without transcription.** Try “First the grass, then the flower, finally the bee”. Named chapters covering the full recording or one named take per picture can also help match photos. For explicitly shuffled diagrams, Pixeloop can infer a tentative sequence from separate parts and their combined view. Pauses guide timing only. With no other clues, ordinary photos stay in upload order.

**Match photos to spoken words.** On an Apple silicon Mac, run `python3 runtime/install-speech.py install` once from the plugin folder with Python 3 and Xcode Command Line Tools installed. It downloads about 42 MB, then retains about 33 MB including multilingual Whisper tiny Q5_1, the locally compiled reader and its license notices. Replace `install` with `status` to check the installation or `remove` to uninstall it. No synthetic voice pack is required.

**For Cantonese or outdoor recordings**, try `python3 runtime/install-speech.py install --model base`. A fresh install downloads about 70 MB and keeps about 61 MB. With an up-to-date reader, switching from Tiny downloads only the 60 MB Base weights and checks them before replacing Tiny. Recognition can take longer. Use `install --model tiny` to switch back. Omitting `--model` keeps an existing choice. Both sizes download only on explicit installation. Preview and export never start recognition.

**How photos help with unclear speech.** On Macs with system image classification, Pixeloop compares objects and legible text in the photos with alternative readings of words in the recording. Only a unique match can help select a photo. Supplied captions, scripts and explicit ordering take priority. Candidate words stay out of captions.

The previous reader still works. Run `python3 runtime/install-speech.py install` again to enable word alternatives. The upgrade downloads about 10 MB of source code to rebuild the reader and reuses the verified local model.

**Quiet passages, accents and background noise.** Try “Match these photos to my Cantonese recording.” Pixeloop adjusts levels and reduces persistent hum and background noise on a private analysis copy. When both microphones capture the same voice, it can favor the cleaner channel. The film uses the original recording. A short take with missing speech can get one more local pass. When noise masks pauses, Pixeloop looks for brief dips between phrases. Without reliable speech cues, it falls back to pauses or the original photo order.

**Mono street interviews.** Try “Match these photos to my Cantonese street interview.” With a single interview and several photos, Pixeloop can use pauses and sustained changes in voice pitch to time cuts even without a transcription model. It cannot identify speakers or separate overlapping voices into tracks.

The built-in reader may listen to a short noisy recording twice. A word heard at the same time in both passes can help select a photo when just one photo shows the matching subject or clearly printed word. These hints stay out of captions. The film keeps the original audio. For overlapping voices, timed subtitles are more reliable.

**Other voices nearby.** When a stereo recording has a clear central narrator and a second voice to the side, the built-in reader tries to reduce that interference and find pauses on the analysis copy. For an interview, say “Keep both speakers” to include both voices in recognition. Spatial separation is skipped for mono recordings and ambiguous directions.

Cantonese, Hokkien, Hakka and regional Mandarin share the same local Chinese recognizer. Photo matching also considers regional names and Cantonese pronunciation. Heavy noise and overlapping voices can cause mismatches. Hokkien and Hakka remain especially difficult. If you have subtitles, include them. Otherwise try short photo names and an order in the brief, such as “First the river, then the house, finally the plane”.

With narration and no script or captions, the installed reader can follow multiple pictures, one diagram with distinct labels or a screen recording. Pixeloop compares them with visible words, Mandarin pronunciations, quantities, colors and common subjects. Unmatched pictures keep their relative order. Short names, numbers and technical terms can be misheard. The first cut uses these hints without displaying them as captions. Recognition runs offline and does not upload audio. Preview and export do not repeat it. Check any separate AI service's access to your media.

**Photos of an experiment.** Try “Show the water level from lowest to highest.” With a fixed camera, a matching background and a clear progression, the first cut can order the shots and keep the framing steady. For a long explanation of one illustration, the camera can move between separated subjects and return to the full view. Say “no zoom” to keep the entire image on screen.

**Screen tutorials.** Try “Edit my screen recording to follow my narration.” For recordings up to two minutes long, Pixeloop looks for newly visible text that matches steps in subtitles, a script or a local transcript. Only the in-point moves. If the timing conflicts, normal clip selection applies. Pauses and corrections remain in the original audio.

On other platforms, a compatible local `whisper-cli` can be used. Set `PIXELOOP_ASR_MODEL` to the absolute model path in the host environment and optionally set `PIXELOOP_ASR_BIN` to the executable. This overrides the managed reader. Set `PIXELOOP_ASR_DISABLE=1` to disable both. Check the licenses for your chosen executable and weights separately.

**Start with a question.** Try “Make a science short for YouTube Shorts. Drop one ball and launch another horizontally from the same height at the same instant. Ignore air resistance. Which lands first?” To show the answer up front, add “Show the result first, then replay in slow motion.” The desktop workflow usually starts with 24 seconds for an original science short without a requested length, recording or template. Review the export locally before you decide where to publish it.

**Speak to the picture.** Try “Show what changes first. Explain why in everyday language. Pause so we can hear the result.” A science plan can link each spoken line to a visible change and earlier steps. Use `pixeloop_narrate` with an approved `planId` in place of `cues` and set `timingOnly` for a measured read. Explicit pronunciations take priority. Unit readings leave display text intact. Silent films and supplied voice recordings do not get automatic narration suggestions.

**Voiceover languages.** Supply the lines in Chinese, English, German, Japanese, Korean, French, or Spanish and choose a matching voice on your device or through your provider. For Chinese, specify the voice you want, such as a Cantonese voice. You can use a recording without installing a voice. Speech recognition and voice synthesis are configured separately.

**Publishing a short.** Use your own recording or a voice cleared for the intended use. Keep macOS system voices for private, noncommercial listening under [macOS Sonoma §2F](https://www.apple.com/legal/sla/docs/macOSSonoma.pdf#page=3). Include your publishing plans in the brief. When Pixeloop recognizes public or commercial use, it stops system voice synthesis before processing the lines. Check older tracks and external voice terms separately. See the [voice component notes](./NOTICE.md#narration-and-voice-files).

To add offline Mandarin, run `python3 -I runtime/mandarin.py install` with Python 3.12 or 3.13 from the project directory. The installer retrieves a [Kokoro voice pack](https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-multi-lang-v1_1.tar.bz2) of about 365 MB from GitHub, verifies its digest and installs Python packages in a private environment. The default location is `~/.local/share/pixeloop/mandarin-v1`. To use a different folder, set `PIXELOOP_MANDARIN_HOME` to the same absolute path during installation and when running Pixeloop. Mandarin science shorts can then use `warm` or `clear` locally. Explicit engines, other local services and selected system voices take precedence in automatic mode. Regular installation, creation and export never download this pack. Before bundling that environment, review the [licenses for the engine, speech data and voices](./NOTICE.md#narration-and-voice-files), including eSpeak NG. Chat, pronunciation planning and review can still use a configured model.

For diagrams use `K.propagation([{id:"input",path:[[0,0],[0,60]],speed:30},{id:"next",after:["input"],seconds:1}])`. The first step takes two model seconds. Use `.at(t).input.trail` for the visible path and `.events.input.end` for sound timing. A join waits for every listed input. Coordinates and speed must use the same scale. The optional second argument `{from,rate}` sets the film start and model seconds per film second. For a label layout pass anchors and measured sizes to `K.illustration(ctx).callouts(items, {box, avoid})`. Each item uses `{at:[x,y],size:[w,h]}`. The safe box and each reserved rectangle use `[x,y,w,h]`. Show a label later if placement returns `null`.

**Pass the melody.** Try “Piano and cello duet. Start with solo piano, pianissimo. At 4 seconds cello joins with long bows. At 8 seconds cello takes over the theme. Keep only piano for the last 3 seconds.” Joining keeps the other player present. Leading transfers the theme. A solo leaves one player audible.

**Instruments and ambience.** Try “Solo acoustic guitar with a babbling brook and birdsong” or “First half with wind through leaves, second half with ocean waves, no music.” Named instruments, solos, ensembles and ambient layers are synthesized locally. You can also import a recorded performance.

In an automatic score, a scene’s `ambience` can override the default with up to four layers of `rain`, `wind`, `forest`, `stream`, `surf`, `fire`, `city` or `room`. Matching layers continue across cuts. Use `[]` for a quiet scene. A generated ambience stem is included as `ambience.wav` in the archive. For precise timing, use a frame event such as `{"kind":"rain","frame":0,"lengthFrames":90,"material":"glass","occlusion":0.6}`. Occlusion ranges from 0 to 1. Authored events stay inside their specified time range.

**Automatic film mix.** New scores follow the edit. In a screen demo, a tap follows the cursor and repeated clicks soften. A chart can mark each row as it settles or play one note when a comparison finishes. A static chart gets no row sounds.

In a film brief, try “No music, only clicks” or “Keep the music, no sound effects.” For instrumental music, try “No drums” or “Rain sounds only in the first half, add solo piano in the second half.” “Rain sounds only” creates a standalone WAV with no instrumental parts or MIDI. Automatic scores follow the new cut when you change its duration. For precise control, use an explicit cue sheet.

Keep speech on a separate `narration` track. Automatic scoring uses the spoken parts of the recording, excluding leading and trailing silence. If you add a voice later, preview and export adjust the mix immediately. Request a new score to change the notes as well.

Speech priority gives quiet words room over music, generated ambience and loud synthesized effects. Adjusting a generated effect’s volume keeps this protection. Imported effects, trimmed stems and duplicate effect tracks retain their own levels. Set `narrationPriority:false` to disable speech priority.

For a full MP4 with the default generated mix, Pixeloop targets −17 LUFS and checks the decoded AAC against a −1.5 dBTP ceiling locally. Imported music, manual stem levels, custom cue sheets and earlier mixes skip this automatic mastering step. A quiet or peak-limited recording can stay below the target.

**Score to picture.** Try “Piano intro, cello enters at 4 seconds, violin takes over at 8 seconds” or “Open with a heartbeat, product reveal at 7 seconds, fade out.” Put on-screen copy in quotes and performance instructions outside them. The local arranger renders short passages for up to three takes, compares melodic movement, speech overlap and accent timing, then renders the selected take at full resolution. A named brand anchors the theme across cuts. Renaming the project leaves the music alone.

Films and standalone scores support 55–180 BPM, 3/4, 4/4, 6/8 and gradual tempo changes. Ask for a “seamless loop” for a repeating bed. If the duration includes a fraction of a beat, the last phrase adjusts to fit. MIDI follows the same tempo map. This applies to the generated score. Narration, effects and recorded ambience follow their own timelines.

To change an existing generated score, use `pixeloop synth <projectId> --bpm 94` or `--brief "No drums from 4 to 6 seconds"`. The arranger keeps the style, performers, theme and manual effects unless you change them. For a new piece, try `pixeloop creative music --title "Echo" --brief "Gentle solo piano, waltz" --bpm 90`. All instruments are synthesized locally.

**Change the playing style.** Try “String quartet, pizzicato in the first half, legato in the second half” or “Flute and felt piano duet, no pedal.” Acoustic guitar supports fingerpicking, a flatpick and palm muting. A timed direction applies to notes that start in that passage. Held notes keep their original articulation.

The arranger moves the inner voices in small steps and leaves room for answers between phrases. It samples the opening, a featured passage and the ending to check how clearly the melody comes through. MIDI carries timing, velocities, sustain pedal events and string pizzicato changes. Playback depends on the receiving instrument library. Use the WAV to hear the local synthesis.

**Mix and captions.** `--audio optional` is the default. `required` needs a track after filtering, not necessarily narration; `silent` removes audio only. `--mix-mode full` uses all tracks. `sfx-only` excludes `music`/`bgm` but retains narration and effects. `plate` removes sound and managed captions, not titles, baked-in subtitles or text drawn by custom HTML. Do not combine `plate` with `--audio required`. `--loudness broadcast` targets −14 LUFS with a −1.5 dBTP ceiling; check the measured AAC result, particularly on short clips.

**Resolution.** `render --scale 2` captures at device pixel ratio (DPR) 2 with the logical layout unchanged. Both dimensions double: 1920×1080 becomes 3840×2160; 1280×720 becomes 2560×1440. `--4k` accepts only 1920×1080 or 1080×1920. Neither scaling nor `--quality ultra` adds detail to a low-resolution source or increases fps. Use `inspect --scale 2` to sample at that DPR. For resource limits try `PIXELOOP_RENDER_WORKERS=1`.

```sh
pixeloop render "$film" --mix-mode plate --4k --out ./outputs/plate.mp4
pixeloop export "$film" --kind jianying-zip --out ./outputs/draft.zip
```

The experimental draft requires a verified silent `plate` of the same version. The picture is flattened; audio and captions are separate. Relinking may be required. `gif`, `webp`, `poster` and `audio` use a completed **non-plate** export of that version. A later `plate` does not replace the film. `audio` still needs the selected film to have an audio stream. Use `otio` for timeline interchange; `svg-story`, `microsite` and `explainer-html` support only compatible content.

By default, `pixeloop render` follows the same export until it finishes or reaches its time limit (5 minutes to 2 hours, depending on the workload). Use `--wait` to set a shorter CLI wait in seconds (greater than 0, up to 300). The CLI exits with a nonzero status if it cannot deliver a file.

In the SDK, `running` means the export is still in progress. Pass the returned job to `studio.waitForExport(job)` to keep waiting. Over HTTP or MCP, check progress with the original export ID. Only use the file path when `state === 'completed'`. Project-specific review requirements still apply.

### Project ZIPs

The ZIP keeps your source files at their original paths. If your project already has an `index.html` or `script.txt`, look for the generated player in `pixeloop-preview.html` and the transcript in `pixeloop-script.txt`. Subtitle files follow the same rule. A number is added if the new name is also taken.

## ESM SDK and local API

```js
import { openStudio } from 'dsh-pixeloop/sdk';
import { writeFile } from 'node:fs/promises';

const studio = openStudio();
try {
  const film = await studio.createCreative({
    kind: 'film', title: 'Coast', duration: 4, fps: 24, withMusic: false,
  });
  const cover = await studio.delivery(film.projectId, film.versionId, 'poster-svg');
  await writeFile('cover.svg', cover.content);
  const job = await studio.renderFilm({ ...film, scale: 2, audioMixMode: 'plate', waitSeconds: 180 });
  const result = await studio.waitForExport(job);
  console.log(result.state, result.path ?? result.error ?? result.id);
} finally {
  await studio.close();
}
```

`delivery` returns `content` or a local `path` plus MIME `type`. The SDK also exports `buildPoster`, `buildOutlinedPoster`, `directFilm`, `synthesizeStudioBundle` and `renderHtmlToVideo`. The one-shot HTML helper creates a temporary project without audio tracks; use `openStudio()` for versioned media and mixing.

The studio uses `POST /api/creative-project`, `GET/POST /api/compositions/:id/creative`, `POST .../style`, `.../scene`, `.../synth-music`, `.../inspect`, `.../render` and `GET .../delivery/:versionId/:kind`. Writes require JSON and the studio's `x-pixeloop-token`; browser writes are same-origin. Pass `revision` and `versionId` for edits. Download stills using the returned `mediaPath`. The studio API and MCP listener are separate.

## MCP and Docker

Use `pixeloop setup` for client configuration, `pixeloop mcp` for stdio or `pixeloop mcp --http 3456` for `http://127.0.0.1:3456/mcp`. Tools include `pixeloop_create_creative`, `pixeloop_read_creative`, `pixeloop_update_creative`, `pixeloop_set_style`, `pixeloop_edit_scene`, `pixeloop_synth_music`, `pixeloop_render_image`, `pixeloop_render` and `pixeloop_export_asset`. File paths are on the server machine.

MCP HTTP defaults to loopback. A non-loopback `PIXELOOP_BIND_HOST` requires `PIXELOOP_MCP_TOKEN` and client `Authorization: Bearer <token>`. Set `PIXELOOP_MCP_ALLOWED_HOSTS` and `PIXELOOP_MCP_ALLOWED_ORIGINS` to specific additional authorities and browser origins if needed. Use TLS across a network.

Both packages include a Dockerfile and a `.dockerignore` file. Build the image locally and review the [component licenses](./NOTICE.md#runtime-components) before sharing it.

```sh
docker build -t pixeloop .
export PIXELOOP_MCP_TOKEN="$(node -p 'require("node:crypto").randomBytes(32).toString("base64url")')"
docker run --rm -p 127.0.0.1:3456:3456 -e PIXELOOP_MCP_TOKEN -v pixeloop-data:/data/pixeloop pixeloop
```

## Verification and packaging

From a source checkout, `npm run test:routes` runs route contracts. `npm run test:routes:native` also uses real Chromium, FFmpeg/FFprobe, zip/unzip and, on macOS, the outline helper. `npm test` runs the source suite; `npm run test:native` sets `PIXELOOP_TEST_NATIVE=1` to enable gated media tests. Some tests need optional local tools even without that flag. A skipped test does not verify a render.

Build the lightweight npm tarball from a source checkout with `python3 scripts/release.py --pack-npm dist`. Its English and Chinese READMEs show the cover without a video link. The package includes runtime `.mjs`, `.py` and `.m` sources, editable templates, text examples and the [benchmark](./BENCHMARK.md) scripts. The cover is included in both packages. Only the source ZIP includes the 32-second film. The source archive also includes tests and desktop acceptance scripts. Neither package includes local test reports. `npm run benchmark:smoke` exercises sample tasks, not a quality ranking. See [Validation](./VALIDATION.md), [desktop setup](./DESKTOP.md) and [agent instructions](./SKILL.md).

[MIT License](./LICENSE)
