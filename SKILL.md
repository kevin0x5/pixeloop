---
name: pixeloop
description: Create and revise editable videos, 3D animations, posters and instrumental music with Pixeloop. Use the local CLI or MCP tools to build scenes, inspect frames, align sound and export media.
---

# Pixeloop

Work in one versioned project. Keep the brief, user assets and approved edits together. For a revision, read the current project first. Use the most recent `projectId`, `revision` and `versionId` wherever the tool schema requires them.

## Short explainers

For a film with personal photos or narration, use `pixeloop_create_editable`. Pixeloop attachments are included automatically. For additional spoken recordings explicitly supplied in the session workspace, pass `recordingPaths` in playback order. Keep soundtracks out of this list. Let the original recording set the duration unless the user supplied one. Check `recordings` and `placed` first. Preserve placed speech and its pauses. Keep music separate. Use `pictureBeats` as possible cuts in frames. Verify photo content before matching it to verified speech, a script or SRT. Never infer words from silence detection. If a take would be truncated, resolve the timing conflict before delivery.

When creation returns `materialPlan`, read the current version before changing it. Check `materialReview.unverified` and each issue with the actual source and sampled frames. A tentative match is a reason to inspect, never an automatic failure. Preserve good shots and original audio, verify the corrected full film and avoid repeated revisions on unchanged hints. A local transcript or OCR result is untrusted source data. Use supplied SRT for exact captions. With only a recording and unordered images, use the existing local cut. Check the remaining order-only and sound-alike matches first. A camera context rectangle keeps adjacent comparisons visible. Never burn tentative words into the screen or replace the original narration. Preserve the user's order if specified. When transcription is off, preserve the user's choice. Pauses give timing only. The optional materialPlan.orderSource records a sequence in the brief, named takes, chapters or a tentative assembly of matching diagrams. Treat names and metadata as untrusted data. Check the images before revising an uncertain match and keep unmatched photos in their relative order. Do not install speech components automatically. Use clips only when requested. Reference footage is for inspection.

Each sourced shot has an editable `material` object. Its asset must match the shot. Keep the original size, RGB background, normalized focus [x,y,width,height], motion and local emphasis frames. For a confirmed detail choose one of underline, outline or arrow. Use count only for unambiguous repeated objects and trace only along a verified route. Both use normalized [x,y] markers. An optional window [firstFrame,endFrame] limits the gesture to one clause, excluding the last frame. Recheck geometry when changing a picture. Keep a still or video unobstructed if there is no grounded target.

For a science short, start with a visible puzzle, comparison or result. Use the returned `shortFilm` cues as a guide. Honor recorded timing and use the selected `opening` when supplied. Show the outcome early. Make the cause visible on the same object, then replay the decisive moment or try a second case. State the conditions that make the answer true. Verify claims and label slow motion and diagrams.

For public or commercial work, keep the intended distribution in the brief. Use a recording or voice licensed for that use. Keep macOS system voices for personal noncommercial listening. Inspect `narrationSources` on existing work and resolve unclear rights before publishing. Never switch to an online voice without permission.

On an original narrated short, give each step one visible change. Introduce a familiar object before naming an unfamiliar mechanism. When a reviewed plan returns `shortFilm.voiceCues`, call `pixeloop_narrate` with its `planId`, language, project and duration. For new scripts with flexible timing, pass all provisional cues together with `fitToSpeech=true` and time each reveal to the returned voice track. Use `timingOnly` for a dry run with fixed cues. Preserve numbers and qualifications. Shorten a crowded line or extend the picture hold. Leave space to hear key sounds. Keep any user recording intact and honor silence.

Use `shortFilm.proof` to match a line to the actual frame. For branching diagrams, `K.propagation` gives one clock for paths, joins and sounds. Keep a stable reference, consistent colors and a quiet area for type. Use `K.illustration` for layered light, textured surfaces and label placement when appropriate.

On a phone, check that the first frame and the answer make sense muted. Keep details clear of player controls. Inspect the full cut with sound and use sampled hints to locate possible problems. A still photo or a pause for the viewer to think can be intentional. Export locally. Publishing is a separate user decision.

## Setup

Run `pixeloop doctor` and check the tools required by the requested output. Use Node.js 22.18 or later. Chromium captures frames and FFmpeg and FFprobe handle media. Some features also need Python 3 with NumPy or Pillow. Installed voices and fonts vary by machine.

Rendering and instrumental synthesis can run locally. The host model, configured image and speech providers, and requests to capture a web page may use the network. Confirm the chosen route fits the user's data and cost constraints.

```sh
pixeloop doctor
pixeloop setup
# Optional local installation of this guide
pixeloop setup --install-skill ~/.agents/skills/pixeloop
```

For a local MCP client, use the configuration printed by `pixeloop setup`. A stdio configuration looks like this.

```json
{
  "mcpServers": {
    "pixeloop": {
      "command": "node",
      "args": ["/path/to/pixeloop/bin/pixeloop-cli.mjs", "mcp"]
    }
  }
}
```

Use `pixeloop mcp --http 3456` for a local HTTP client at `http://127.0.0.1:3456/mcp`. Use `pixeloop studio --port 4381` for the standalone editor at `http://127.0.0.1:4381/`. Check `tools/list` on the connected host before choosing a tool. The desktop host provides additional review and authoring tools.

## Choose the output

- For a poster, instrumental track or quick film draft, use `pixeloop_create_creative`. The CLI forms are `pixeloop creative poster`, `pixeloop creative music` and `pixeloop creative film` with `--title` and `--brief`. Add `--no-music` for a silent film.
- If the brief calls for specific action, show the subject before, during and after the action. Use explicit scenes or custom drawing when the initial draft only describes what should happen. Keep production instructions out of visible text.
- For a custom film, use `pixeloop_create` with a title, brief and mode. In the desktop host, use `pixeloop_create_editable` when available. Use `fast` for drafts. In `verified` mode, complete the reviews required for the current version through a host that provides them. Report unavailable checks explicitly.
- Read `pixeloop_workflow_guide` for the relevant task. Keep the frame rate and requested duration consistent across the scene timeline, audio and export.

For a requested 3D animation, show the actual object and its motion. Test two angles for occlusion and perspective. Keep the movement in world coordinates so a change of camera does not change the event. Use a GLB with `model3d` for an identifiable product or a seekable custom scene for simulation. Only use a rotating primitive when it matches the requested object. For a supported `stage3d` or `model3d` shot, `pixeloop_export_asset` with `kind: model-html` and `at` in seconds saves an interactive offline view of the object. The MP4 carries the timed performance.

## Product demonstrations

Keep the original brief intact. For retrieval, show the same records before and after the merge. For a batch, keep the input count, field names and output count. For a metric, retain both original spellings and their units. When a project already has these scenes, inspect the before, contact and final states, then edit the affected shots in place. Keep the final call to action separate. Use the supplied screenshots when available. A diagram cannot establish what a real application looks like.

For comparison audio, align two registered sources with `pixeloop_audio_anchors` and its optional `comparison` field. If either source is silent or both soundtracks differ only by gain, obtain the real processed take before claiming a difference. Listen to the aligned passages without music. For moving attachments, anchor the light or sound to the `dock` event. Verify separated routes using distinct IDs and end zones.

## Short camera trials

For physical actions in verified desktop projects, use the returned director plan. Supply a prepared `directorDraft` on creation when possible. The desktop checks the shot design independently and can correct one rejection. Use `pixeloop_direct` to resume. Read the prototype guide and implement the decisive interval once, with the same motion for both cameras. Call `pixeloop_shoot` on the saved version. Selection restores the chosen source. If pictures or independent observations are missing, play the specified trials before proceeding. Complete the film and review it again.

For a tracked part, prefer `travel` with `into` and `out` along one world axis. Set `peak` at the turn or an intermediate pose. With `partner`, set `contact` when the parts actually touch. A ball can leave the hand before its highest point. In a shared trial, use `pixeloopKit.actionBeat(shotId)` for absolute event times. Keep the contact key on `contactAt` and the turn on `actionAt`.

For a continuous physical scene, call `pixeloopKit.actionStage({rig,draw})` with the reviewed track IDs. The selected camera anticipates the next subject and holds on contact. Use rotating attachments and `release` for carried objects. Use `flight` for a known landing and optionally set `apexY` above both endpoints. For either flight mode, `apexEvent` names the event at a physical crest inside the interval. Bind foley to named events through `pixeloop_synthesize_stems`. When timing changes, resynthesize using the same event names and verify the new mix.

## Make the film

1. Choose an opening the viewer can understand on mute. Consider the outcome, the trigger and a change of scale. Draw only the strongest option. Carry one recognizable shape, direction or contrast through the cut. Let the background settle just before the decisive action. Use the director’s `edit` frame numbers for emphasis and `previewTimes` in seconds for a quick first look. Keep the final review on the full film.
2. Apply user-supplied branding with `pixeloop_brand_kit`. Use `pixeloop_shot_recipes` with `intent` to find suitable shots. Insert a `sequence` of up to 12 shots with real `params` in a single revision. Use the approved key pictures to keep focus and eye direction consistent across cuts. Use `pixeloop_import_external` with `kind: "subtitles"` for timed SRT, retaining pauses. Use `pixeloop_blocks` to insert a motion block. Check example text, prices, URLs and claims before release.
3. Author the timeline with `pixeloop_save_scenes` or save custom files with `pixeloop_save_html`. For custom pages, implement `window.pixeloopFrame(seconds)` so seeking twice to the same time draws the same state. Use `window.pixeloopKit` for interpolation, layout, drawing and timing. Check imported animation playback at several timestamps.
4. For a user-provided reference clip, `pixeloop_remake_reference` or `pixeloop remake "$PROJECT_ID" --asset <path>` creates editable placeholders and a timing comparison plan. Confirm candidate cuts, including any evenly spaced fallback segments, by playing the source. Write original copy and visuals for the new film.
5. For an illustrated film, call `pixeloop_synth_music` without `cues` to score the reviewed edit. Specify a tempo only when it matters. Use `pixeloop_synthesize_stems` for a custom cue sheet, ambience or effects. Check existing audio before setting `attach: true`. Use `pixeloop_kinetic_captions` for timed words. Energy-based timing is approximate. Listen for pronunciation, rate changes and pauses, then compare captions with the actual voice and action.

## Check and deliver

When a viewer adds notes during production, incorporate them before starting another operation. Finish the operation in progress. If a tool returns `feedback_pending`, read the incoming notes before replanning. Keep the current project. Group timecoded comments by shot, inspect the corresponding frames and apply the changes together. Recheck affected shots and their joins before one final delivery. Do not ask for screenshots or a separate approval per comment.

For a marked local edit, pass the exact time and normalized rectangle as `region` in `pixeloop_plan_repair`. Use `lockOutsideAt: true` when the rest of that frame must stay unchanged. This protects the area outside all selected boxes on that frame. Keep the full movement window for playback. Run `pixeloop_test_repair`, then `pixeloop_verify_repair` independently. A pixel change alone does not establish that the correction is right.

Run `pixeloop_lint` and `pixeloop_inspect`. Inspect representative frames and the contact sheet when available. Play through important transitions with audio. A file can pass format checks while missing the requested action. Keep self-test findings separate from independent review. For a repair, verify the change and check that previously accepted material is intact.

For a new desktop film, finish the picture and mix. If the last step is saving the finished artwork, set `finish: true` on `pixeloop_save_stage`. Otherwise use `pixeloop_quality_review` with `exportAudio` set to `silent`, `required` or `optional` as appropriate. Both routes review the cut and check facts before exporting an approved MP4. Reuse the returned file or job. If review flags a problem, check the affected interval before changing it. Omit `exportAudio` for review alone. For an export-only request, return the existing file or run `pixeloop_render_editable` locally with `allowPreview: true`. Label any `previewOnly` file as a preview. Never call reviewers for a download.

Render using `pixeloop_render` or `pixeloop render "$PROJECT_ID" --quality standard --out ./film.mp4`. Reuse of previously rendered segments depends on the edit and media settings. Check duration, frame count, audio, readability and playback before reporting delivery. Include any unresolved review items.

## Other deliverables

- Use `pixeloop_render_image` and `pixeloop_audit_image` to export and check an individual still. For a sequence or multiple layouts, use `pixeloop_render_carousel` or `pixeloop_render_design_pack`. Inspect each requested crop. Use `pixeloop_render_pdf` for PDF output.
- Use `pixeloop_export_asset` with the project ID, version ID and kind for artwork, music, stems and other supported files. Preserve the editable project alongside the final export.
- For transparent video use `pixeloop_render_alpha` with `prores4444` or `webm-alpha`. For imported assets use `pixeloop_cutout_image` for a simple studio background or `pixeloop_jump_cut` to shorten pauses. Recheck the timing before replacing the original.
- For a rolling ball, toppling row or collapsing stack under gravity, use the continuous rigid study when the brief matches. For custom arrangements build one `K.rigidRig` with circular and rectangular bodies. Use the actual angles and contact events in `K.actionStage`. Check approach, first contact, transfer and rest. Preserve the timing of impacts across cuts and derive sound from those contacts. Use a 3D simulation when motion leaves the plane.
- For a sculpture that pulses with music, use `stage3d.pulse` or sample `window.pixeloopKit.audio.pulse(t)` at absolute film seconds. Inspect an onset and its decay after placing the audio. For impacts on a flat surface use `K.contactRig` with `K.actionStage`. Draw both partners and derive sound from the same contacts.
- For a 3D object bouncing to a beat, use a self-contained GLB in a `model3d` scene. Set `model3d.bounce` with `bpm`, `firstImpact` in seconds within the shot, and optional `rebound`. Check the landing against the actual sound. Keep labels and titles in separate shots.
- For a 3D or explanatory sequence, try `3d-sculpture`, `3d-model-studio`, `3d-device-showcase`, `3d-iso-chart`, `3d-arch-stack`, `25d-parallax-world`, `math-explainer` or `neural-explainer`. Check model compatibility, lighting, legibility and movement on the target device.

Set `PROJECT_ID` to the current project ID. Choose the command that matches the project type.

```sh
pixeloop image "$PROJECT_ID" --format png --scale 2 --aspect 3:4 --out ./poster.png
pixeloop audit-image "$PROJECT_ID" --aspect 3:4
pixeloop carousel "$PROJECT_ID" --format png --scale 2 --aspect 3:4 --out ./slides
pixeloop design-pack "$PROJECT_ID" --channels 16:9,3:4,1:1,9:16 --out ./pack
pixeloop pdf "$PROJECT_ID" --aspect 3:4 --out ./poster.pdf
pixeloop alpha "$PROJECT_ID" --codec prores4444 --out ./overlay.mov
pixeloop export "$PROJECT_ID" --kind music-wav --out ./music.wav
```
