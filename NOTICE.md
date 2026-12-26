# Software and media

Pixeloop source is distributed under the [MIT license](LICENSE). Retain the copyright and permission notice with copies or substantial portions of the software.

## Runtime components

The source tree includes the Pixeloop plugin, local studio and command line tools. Depending on the feature, the application calls separately installed Chromium, FFmpeg, FFprobe, Python, NumPy, Pillow, Tesseract, archive utilities or system media and font APIs. The desktop client uses the host's React runtime. The optional browser tests use Playwright and React.

Pixeloop runs FFmpeg and FFprobe as separate programs. Neither the source ZIP nor the npm package includes them. The default MP4 encoder is `libx264`. [FFmpeg licensing](https://ffmpeg.org/legal.html) depends on the build. Enabling [GPL components such as libx264](https://github.com/FFmpeg/FFmpeg/blob/master/LICENSE.md#external-libraries) makes that FFmpeg build subject to the GPL. Check `ffmpeg -L` and `ffmpeg -buildconf` before redistributing a binary.

Neither package includes a prebuilt container image. Building the Dockerfile installs Chromium, FFmpeg and other Debian packages, including [Noto CJK](https://github.com/notofonts/noto-cjk/blob/main/Sans/LICENSE) and [DejaVu](https://github.com/dejavu-fonts/dejavu-fonts/blob/master/LICENSE) fonts. Before sharing a built image, inventory the actual packages and versions, preserve required notices and meet any corresponding source requirements. Debian package notices are normally in `/usr/share/doc/<package>/copyright`. Check browser and font licenses separately if you supply your own builds or fonts.

## Cantonese pronunciations

The [reading table](runtime/cantonese-readings.mjs) groups characters by the kCantonese field from [Unicode 17.0.0 Unihan data](https://www.unicode.org/Public/17.0.0/ucd/Unihan.zip). The table includes the full Unicode License v3 notice. Keep it with redistributions of the data.

## Narration and voice files

The source ZIP and npm package include the integration code. Voice weights, speaker embeddings, speech engines and their model files are separate installations. Pixeloop does not download them on package installation, creation or export.

- **System voices.** Keep macOS system voices for personal, noncommercial listening. [macOS Sonoma §2F](https://www.apple.com/legal/sla/docs/macOSSonoma.pdf#page=3) restricts public sharing, including nonprofit use. Check the terms for your OS version. For public films, use your own recording or a voice licensed for that purpose.
- **Optional Mandarin installation.** The voice pack and its Python environment are installed separately, only on request. The [Kokoro v1.1 Chinese model card](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh) and [sherpa-onnx 1.13.3](https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.3/LICENSE) identify Apache-2.0. The converted archive also contains speaker data, dictionaries, lexicons, transducers and `espeak-ng-data`. Review each component before redistributing it. The [sherpa-onnx build](https://github.com/k2-fsa/sherpa-onnx/blob/v1.13.3/cmake/espeak-ng-for-piper.cmake) can compile [eSpeak NG under GPLv3](https://github.com/csukuangfj/espeak-ng/blob/f6fed6c58b5e0998b8e68c6610125e2d07d595a7/COPYING) into the Python extension. Inspect the actual binaries, linked components and data files, including the installed ONNX Runtime and NumPy notices, before sharing a bundled application or container. Preserve applicable licenses and notices and meet corresponding source obligations where required.
- **Other integrations.** Check the installed executable and its voice model separately. For example, [OHF Piper](https://github.com/OHF-Voice/piper1-gpl/blob/main/COPYING) uses GPLv3. [edge-tts](https://github.com/rany2/edge-tts/blob/master/LICENSE) uses LGPLv3 except for `srt.py`, which uses MIT. Check service terms for online synthesis, data handling and publication of the resulting audio.

When releasing a film, verify permission to use the voice and the recording for the intended audience. The tool reports the engine where known. That record cannot establish rights to an individual voice, a recording, or a service's output.

## Optional offline speech recognition

Neither package contains a recognition model, a compiled reader or a copy of the inference library. The explicit Apple silicon installer downloads two pinned inputs and verifies their SHA-256 digests. It builds a CPU-only reader locally using Apple's system Accelerate framework. No server or additional speech synthesizer is installed.

- [Whisper code and model weights](https://github.com/openai/whisper#license) are released under MIT, © 2022 OpenAI. The installer uses multilingual [Tiny Q5_1](https://huggingface.co/ggerganov/whisper.cpp/blob/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny-q5_1.bin) or [Base Q5_1](https://huggingface.co/ggerganov/whisper.cpp/blob/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-base-q5_1.bin). Only one weight file is retained after a successful install.
- [whisper.cpp v1.9.6 and its included ggml CPU code](https://github.com/ggml-org/whisper.cpp/blob/v1.9.6/LICENSE) use MIT, © 2023–2026 The ggml authors. The [CPU implementation](https://github.com/ggml-org/whisper.cpp/blob/v1.9.6/ggml/src/ggml-cpu/ops.cpp) also credits the MIT-licensed YaRN implementation, © 2023 Jeffrey Quesnelle and Bowen Peng.

The local installation preserves the complete notices as `LICENSE.whisper`, `LICENSE.ggml` and `LICENSE.yarn`. Keep the corresponding copyright and permission notices with redistributed copies. If using a separately installed reader or different weights, check those specific artifacts and any linked dependencies.

## Introductory film and templates

The source ZIP includes the 32-second Pixeloop introduction (`assets/pixeloop.mp4`). The npm package includes the cover only. Neither package includes project histories or verification recordings.

Editable templates contain sample names, numbers, offers and scenarios to illustrate layouts. Replace them with verified information before publication.

## Your projects

Check the licenses and permissions for fonts, images, music, voice models and imported material you use. Software licensing does not grant rights to third-party assets or trademarks. Product and service names identify interfaces, formats and optional integrations.
