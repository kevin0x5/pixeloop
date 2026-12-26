"""Opt-in CPU reader for Apple silicon. Never called by creation or export."""
import argparse
import concurrent.futures
import hashlib
import json
import os
import platform
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

MODEL = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny-q5_1.bin"
BASE = MODEL.replace("ggml-tiny-", "ggml-base-")
BASE_SHA = "422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898"
SOURCE = "https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v1.9.6"
MODEL_SHA = "818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7"
SOURCE_SHA = "7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445"
OPENAI_LICENSE_SHA = "b5d65a59060e68c4ff940e1eddfa6f94b2d68fdf58ed7f4dd57721c997e35e9d"
HOME = Path(os.getenv("PIXELOOP_ASR_HOME") or Path.home()/".local/share/pixeloop/speech-v1")
READER = Path(__file__).resolve().with_name("speech-reader.cpp")
MODELS = {"tiny": (MODEL, MODEL_SHA, 32152673), "base": (BASE, BASE_SHA, 59707625)}
PREVIOUS_WRAPPER = "95c07cd3029c88c772c94952be9552aaaa50841afbc0b29d80b94e645433cbf7"
FILES = {"reader", "LICENSE.whisper", "LICENSE.ggml", "LICENSE.yarn", "install.json"}


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024*1024), b""):
            sha.update(block)
    return sha.hexdigest()


def download(url, target, expected, limit=34000000):
    subprocess.run(["/usr/bin/curl", "-q", "-fsSL", "--proto", "=https", "--proto-redir", "=https",
                    "--connect-timeout", "15", "--max-time", "240", "--retry", "2",
                    "--max-filesize", str(limit), "-o", str(target), url], check=True)
    target.chmod(0o600)
    if target.stat().st_size > limit or digest(target) != expected:
        raise SystemExit("Unexpected SHA-256 for " + target.name)


def extract(archive, work):
    with tarfile.open(archive, "r:gz") as tar:
        for member in tar:
            p = Path(member.name)
            if not member.isfile() or ".." in p.parts or p.parts[0] != "whisper.cpp-1.9.6":
                continue
            rel = p.relative_to("whisper.cpp-1.9.6")
            if str(rel) != "LICENSE" and rel.parts[0] not in {"include", "src", "ggml"}:
                continue
            output = work/rel
            output.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(member) as src, output.open("xb") as dst:
                shutil.copyfileobj(src, dst)


def compile_reader(work, target):
    # Build the pinned CPU implementation only. No server, dynamic backends
    # or Python inference packages are installed.
    units = ["src/whisper.cpp", "src/aneforge/whisper-aneforge.cpp", str(READER)]
    units += ["ggml/src/" + s for s in """
        ggml.c ggml.cpp ggml-alloc.c ggml-backend.cpp ggml-backend-meta.cpp
        ggml-opt.cpp ggml-threading.cpp ggml-quants.c gguf.cpp ggml-backend-dl.cpp
        ggml-backend-reg.cpp""".split()]
    units += ["ggml/src/ggml-cpu/" + s for s in """
        ggml-cpu.c ggml-cpu.cpp repack.cpp hbm.cpp quants.c traits.cpp amx/amx.cpp
        amx/mmq.cpp tiled/tiled.cpp tiled/tiled-kernel.cpp binary-ops.cpp unary-ops.cpp
        vec.cpp ops.cpp arch/arm/quants.c arch/arm/repack.cpp""".split()]
    (work/"ggml/src/ggml-version.h").write_text(
        '#pragma once\n#define GGML_VERSION "1.0.0"\n#define GGML_COMMIT "whisper-v1.9.6"\n')

    def build(unit):
        index, name = unit
        cpp = name.endswith(".cpp")
        obj = str(index) + ".o"
        subprocess.run(["/usr/bin/clang++" if cpp else "/usr/bin/clang", "-std=c++17" if cpp else "-std=c11",
                        "-DGGML_USE_CPU", "-DGGML_USE_ACCELERATE", '-DWHISPER_VERSION="1.9.6"',
                        "-Iggml/include", "-Iggml/src", "-Iggml/src/ggml-cpu", "-Iinclude",
                        "-Isrc", "-DNDEBUG", "-O3", "-mcpu=native", "-c", name, "-o", obj],
                       check=True, cwd=work)
        return obj

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        objects = list(pool.map(build, enumerate(units)))
    subprocess.run(["/usr/bin/clang++", *objects, "-framework", "Accelerate", "-Wl,-dead_strip",
                    "-o", str(target)], cwd=work, check=True)
    subprocess.run(["/usr/bin/strip", "-x", str(target)], check=True)
    target.chmod(0o700)


def licenses(work, out):
    # Same MIT terms. Check the complete reconstructed model license against
    # https://github.com/openai/whisper/blob/main/LICENSE before installing.
    license_text = (work/"LICENSE").read_bytes()
    (out/"LICENSE.ggml").write_bytes(license_text)
    author = b"2023-2026 The ggml authors"
    (out/"LICENSE.whisper").write_bytes(license_text.replace(author, b"2022 OpenAI"))
    if digest(out/"LICENSE.whisper") != OPENAI_LICENSE_SHA:
        raise SystemExit("Unexpected model license")
    (out/"LICENSE.yarn").write_bytes(license_text.replace(author, b"2023 Jeffrey Quesnelle and Bowen Peng"))
    for notice in out.glob("LICENSE.*"):
        notice.chmod(0o600)


def weights(out, name):
    url, sha, size = MODELS[name]
    print(f"Downloading and verifying Whisper {name} Q5_1 ({size:,} bytes)", flush=True)
    download(url, out/(name+".bin"), sha, size)
    return dict(model=sha, modelUrl=url)


def manifest(out, info):
    (out/"install.json").write_text(json.dumps(info, indent=2) + "\n")
    (out/"install.json").chmod(0o600)


def install(name):
    if (platform.system(), platform.machine()) != ("Darwin", "arm64"):
        raise SystemExit("This installer requires Apple silicon. See REFERENCE.md for whisper-cli.")
    subprocess.run(["/usr/bin/xcode-select", "-p"], stdout=subprocess.DEVNULL, check=True)
    HOME.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME.parent) as temp:
        work = Path(temp)
        out = work/"install"
        out.mkdir(mode=0o700)
        print("1/3  Downloading and verifying whisper.cpp 1.9.6", flush=True)
        download(SOURCE, work/"src.tgz", SOURCE_SHA)
        extract(work/"src.tgz", work)
        licenses(work, out)
        print("2/3  Building the local reader", flush=True)
        compile_reader(work, out/"reader")
        print("3/3 ", end="")
        manifest(out, dict(format="pixeloop-speech-v1", reader=digest(out/"reader"), wrapper=digest(READER),
                           source=SOURCE_SHA, sourceUrl=SOURCE, **weights(out, name)))
        if HOME.exists() or HOME.is_symlink():
            raise SystemExit("Destination already exists")
        out.rename(HOME)


def installed():
    def trusted(item):
        s = item.lstat()
        return not item.is_symlink() and s.st_uid == os.getuid() and not (s.st_mode & 0o022)

    if not trusted(HOME) or not HOME.is_dir():
        raise SystemExit("Unsafe installation directory")
    entries = {p.name for p in HOME.iterdir()}
    present = {k for k in MODELS if k+".bin" in entries}
    if (entries != FILES | {k+".bin" for k in present}
            or any(not trusted(p) or not p.is_file() for p in HOME.iterdir())
            or (HOME/"install.json").stat().st_size > 4096):
        raise SystemExit("Unexpected directory contents. No changes made.")
    info = json.loads((HOME/"install.json").read_text())
    active = next((k for k in present if MODELS[k][1] == info.get("model")), None)
    if (info.get("format") != "pixeloop-speech-v1" or not active
            or any(digest(HOME/(k+".bin")) != MODELS[k][1] for k in present - {active})):
        raise SystemExit("Unknown installation. No changes made.")
    return info, active, present


def upgrade_reader(info):
    # Only an explicit install may rebuild. Keep the verified weights,
    # licenses and working reader until the new binary is ready.
    with tempfile.TemporaryDirectory(dir=HOME.parent) as temp:
        work = Path(temp)
        print("Updating local reader, keeping installed weights", flush=True)
        download(SOURCE, work/"src.tgz", SOURCE_SHA)
        extract(work/"src.tgz", work)
        compile_reader(work, work/"reader")
        upgrade = dict(wrapper=digest(READER), reader=digest(work/"reader"))
        # Either side of the binary rename remains usable after a crash.
        manifest(work, dict(info, upgrade=upgrade))
        (work/"install.json").replace(HOME/"install.json")
        (work/"reader").replace(HOME/"reader")
        info.update(upgrade)
        manifest(work, info)
        (work/"install.json").replace(HOME/"install.json")


def manage(cmd, name):
    if not HOME.exists():
        if cmd != "install":
            print("Not installed")
            return
        install(name or "tiny")
    info, active, present = installed()
    if cmd == "remove":
        for filename in FILES | {k+".bin" for k in present}:
            (HOME/filename).unlink()
        HOME.rmdir()
        print("Removed the local speech reader.")
        return
    reader, wrapper = digest(HOME/"reader"), digest(READER)
    pending = info.pop("upgrade", None)
    if (isinstance(pending, dict) and info.get("wrapper") == PREVIOUS_WRAPPER
            and pending.get("wrapper") == wrapper and pending.get("reader") == reader):
        info.update(reader=reader, wrapper=wrapper)
    if (info.get("reader") != reader or info.get("wrapper") not in (wrapper, PREVIOUS_WRAPPER)
            or info.get("source") != SOURCE_SHA or digest(HOME/"LICENSE.whisper") != OPENAI_LICENSE_SHA
            or digest(HOME/(active+".bin")) != MODELS[active][1]):
        raise SystemExit("Installation changed. Run remove and then install to rebuild.")
    if cmd == "install":
        if info["wrapper"] != wrapper:
            upgrade_reader(info)
        elif pending is not None:
            with tempfile.TemporaryDirectory(dir=HOME.parent) as temp:
                manifest(Path(temp), info)
                (Path(temp)/"install.json").replace(HOME/"install.json")
        if name and active != name:
            # Keep the verified reader usable until the new weights are complete.
            # A crash on either side of the atomic manifest swap can leave both
            # pinned files. A repeat install removes only the inactive one.
            with tempfile.TemporaryDirectory(dir=HOME.parent) as temp:
                work = Path(temp)
                if name not in present:
                    info.update(weights(work, name))
                    (work/(name+".bin")).rename(HOME/(name+".bin"))
                    present.add(name)
                else:
                    info.update(model=MODELS[name][1], modelUrl=MODELS[name][0])
                manifest(work, info)
                (work/"install.json").replace(HOME/"install.json")
                active = name
        for k in present - {active}:
            (HOME/(k+".bin")).unlink()
    print("Ready:", active, HOME, sum(p.stat().st_size for p in HOME.iterdir()), "bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["install", "status", "remove"])
    parser.add_argument("--model", choices=MODELS, help="install only, replace current weights (default: keep or tiny)")
    args = parser.parse_args()
    if args.model and args.command != "install":
        parser.error("--model requires install")
    if not HOME.is_absolute() or HOME.is_symlink():
        raise SystemExit("Use an absolute, non-symlink installation directory")
    if args.command != "install" and not HOME.exists():
        print("Not installed")
        return
    if os.name != "posix":
        raise SystemExit("This installer requires Apple silicon. See REFERENCE.md for whisper-cli.")
    import fcntl
    HOME.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    fd = os.open(HOME.parent, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        manage(args.command, args.model)
    finally:
        os.close(fd)


if __name__ == "__main__":
    main()
