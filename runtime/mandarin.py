"""Install or run the optional offline Mandarin voice for short explanations."""

import argparse
import hashlib
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import venv
import wave

MODEL = "kokoro-multi-lang-v1_1"
URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/{MODEL}.tar.bz2"
DIGEST = "b78e1ac42b852e839cceaafbe88f66806bf5860992d1d7b9a3f2ad1198427aed"


def engine(home):
    import sherpa_onnx as so

    root = home / MODEL

    def path(name):
        return str(root / name)

    model = so.OfflineTtsKokoroModelConfig(
        model=path("model.onnx"), tokens=path("tokens.txt"), voices=path("voices.bin"),
        data_dir=path("espeak-ng-data"), lang="zh",
        lexicon=",".join(map(path, ("lexicon-zh.txt", "lexicon-us-en.txt"))))
    config = so.OfflineTtsConfig(
        model=so.OfflineTtsModelConfig(kokoro=model, num_threads=3),
        rule_fsts=",".join(path(f"{kind}-zh.fst") for kind in ("date", "phone", "number")),
        max_num_sentences=1, silence_scale=0.32)
    if not config.validate():
        raise ValueError("Incomplete voice files")
    return so.OfflineTts(config)


def synthesize(home, folder):
    import numpy as np

    entries = json.loads((folder / "lines.json").read_text(encoding="utf8"))
    if not 1 <= len(entries) <= 60:
        raise ValueError("Invalid line count")
    voice = engine(home)
    for index, entry in enumerate(entries):
        text, sid, speed = entry["text"], entry["sid"], entry["speed"]
        if not 0 < len(text) <= 4800 or sid not in (3, 60) or not 0.8 <= speed <= 1.35:
            raise ValueError("Invalid speech parameters")
        # Some lexicons eat a full stop between two Chinese clauses.
        # Split there, never at decimal points or inside a quoted number.
        parts = re.split(r"(?<=[。？！])\s*(?=[\u3400-\u9fffA-Za-z0-9])", text)
        if len(parts) > 12 or any(len(p.strip()) < 3 for p in parts):
            parts = [text]
        pieces = []
        for part in parts:
            audio = voice.generate(part, sid=sid, speed=speed)
            samples = np.asarray(audio.samples, dtype=np.float32)
            if not samples.size or not np.isfinite(samples).all() or np.abs(samples).max() < 0.0001:
                raise ValueError("No speech")
            if pieces:
                pieces.append(np.zeros(round(audio.sample_rate * 0.23), dtype=np.float32))
            pieces.append(samples)
        pcm = np.concatenate(pieces)
        with wave.open(str(folder / f"{index}.wav"), "wb") as out:
            out.setparams((1, 2, audio.sample_rate, 0, "NONE", ""))
            out.writeframes(np.rint(pcm.clip(-1, 1) * 32767).astype("<i2").tobytes())


def install(home, archive):
    if (home / "ready").is_file() and (home / "ready").read_text().strip() == DIGEST:
        print("Already installed", home)
        return
    if sys.version_info < (3, 12):
        raise SystemExit("Run the installer with Python 3.12 or 3.13.")
    home.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    if home.exists():
        raise SystemExit("Choose an empty installation path. The existing folder was left intact.")
    print("Optional local voice. Review the model, speaker and runtime terms before publication or redistribution. "
          "The installation includes eSpeak NG data. See the voice component notes in the release.", flush=True)
    with tempfile.TemporaryDirectory(dir=home.parent) as tmp:
        source = archive or Path(tmp) / "voice.tar.bz2"
        if not archive:
            print("Downloading Kokoro v1.1 Mandarin", flush=True)
            with urllib.request.urlopen(URL, timeout=120) as response, source.open("wb") as dest:
                shutil.copyfileobj(response, dest)
        with source.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != DIGEST:
                raise SystemExit("Voice archive checksum mismatch. Installation stopped.")
        home.mkdir(mode=0o700)
        try:
            with tarfile.open(source, "r:bz2") as bundle:
                bundle.extractall(home, filter="data")
            venv.create(home / "env", with_pip=True)
            python = home / "env" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
            subprocess.run([python, "-I", "-m", "pip", "install", "--disable-pip-version-check",
                            "--only-binary=:all:", "sherpa-onnx==1.13.3", "numpy>=1.26,<3"], check=True)
            subprocess.run([python, "-I", Path(__file__).resolve(), "check", "--home", home], check=True)
            (home / "ready").write_text(DIGEST, encoding="ascii")
        except BaseException:
            shutil.rmtree(home)
            raise
    print("Offline Mandarin voice ready", home)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("install", "check", "read"))
    parser.add_argument("--home", type=Path)
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--folder", type=Path)
    args = parser.parse_args()
    if args.home is None:
        custom = os.environ.get("PIXELOOP_MANDARIN_HOME")
        if custom is not None and not Path(custom).is_absolute():
            parser.error("PIXELOOP_MANDARIN_HOME must be an absolute path")
        args.home = (Path(custom) if custom else
                     Path.home() / ".local/share/pixeloop/mandarin-v1")
    if args.command == "install":
        install(args.home, args.archive)
    elif args.command == "check":
        if engine(args.home).num_speakers <= 60:
            raise ValueError('Incomplete voice table')
    else:
        synthesize(args.home, args.folder)
