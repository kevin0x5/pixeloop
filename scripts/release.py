"""Build or verify a Pixeloop source release using the Python standard library."""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import tarfile
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "Pixeloop/"
EXECUTABLES = {"bin/pixeloop-cli.mjs", "scripts/desktop-acceptance.mjs", "scripts/start.sh"}
SOURCE_ONLY = {
    ".gitattributes", ".gitignore", ".github/workflows/ci.yml",
    "assets/pixeloop.mp4", "scripts/check-commercial-films.mjs", "scripts/check-aac-matrix.mjs", "scripts/check-poster-matrix.mjs",
    "scripts/desktop-acceptance.mjs", "scripts/desktop-window-test.py", "scripts/web-acceptance.mjs",
    "scripts/release.py", "test/fixtures/native-template-examples.mjs", "test/fixtures/open-svg-story.mjs", "test/impact-benchmark.mjs",
    "test/test_release.py",
}
# Only source code in these directories may be discovered by wildcard.
MODULE = re.compile(r"runtime/[a-z0-9_-]+\.(?:mjs|m|py)|test/[a-z0-9_-]+\.test\.mjs")
# Independent of package.json so a broader npm "files" entry cannot silently
# change the expected distribution or add local materials to the source ZIP.
RUNTIME_FILES = {
    "package.json", "Dockerfile", ".dockerignore", "LICENSE", "NOTICE.md",
    "SECURITY.md", "CONTRIBUTING.md",
    "README.md", "README.zh-CN.md", "REFERENCE.md", "REFERENCE.zh-CN.md", "SKILL.md",
    "DESKTOP.md", "ARCHITECTURE.md", "TEMPLATES.md", "VALIDATION.md", "BENCHMARK.md",
    "bin/pixeloop-cli.mjs", "client/desktop.js", "cordis.patch.yml", "runtime/template-examples.json", "runtime/speech-reader.cpp",
    "web/app.js", "web/app.css", "web/index.html", "assets/pixeloop.jpg", "assets/pixeloop.svg",
    "scripts/start.sh", "scripts/dsh-desktop.mjs", "scripts/check-material-strikes.mjs",
    "scripts/creative-benchmark.mjs", "scripts/creative-benchmark-review.mjs",
    "scripts/creative-benchmark-tasks.mjs",
}


def check_names(expected, actual):
    found = set(actual)
    if len(found) != len(actual):
        raise ValueError("Duplicate archive entry")
    if expected != found:
        raise ValueError(f"Missing {sorted(expected - found)} / unexpected {sorted(found - expected)}")


def check_manifest(package):
    """Check the offline install contract before packaging."""
    for field in ("dependencies", "optionalDependencies", "peerDependencies",
                  "bundledDependencies", "bundleDependencies"):
        if package.get(field):
            raise ValueError(f"Review new package dependencies: {field}")
    hooks = {
        "preinstall", "install", "postinstall", "prepublish", "preprepare",
        "prepare", "postprepare", "prepack", "postpack", "dependencies",
    }
    active = hooks.intersection(package.get("scripts", {}))
    if active:
        raise ValueError(f"Unexpected lifecycle hooks: {sorted(active)}")


def inventory():
    runtime = set(RUNTIME_FILES)
    source = set(SOURCE_ONLY)
    for folder in ("runtime", "test"):
        for path in (ROOT / folder).iterdir():
            name = path.relative_to(ROOT).as_posix()
            if MODULE.fullmatch(name):
                (runtime if folder == "runtime" else source).add(name)
    source.update(runtime)
    for name in sorted(source):
        path = ROOT / name
        if path.resolve() != path or not path.is_file():
            raise ValueError(f"Missing file or symbolic link: {name}")
    with (ROOT / "package.json").open(encoding="utf-8") as manifest:
        check_manifest(json.load(manifest))
    # A tracked extra file would also be exposed by the repository's own source download.
    if (ROOT / ".git").exists():
        tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT)
        check_names(source, tracked.decode().split("\0")[:-1])
        subprocess.run(["git", "diff", "--quiet", "HEAD", "--"], cwd=ROOT, check=True)
    return source, runtime


def npm_content(name):
    data = (ROOT / name).read_bytes()
    if name not in {"README.md", "README.zh-CN.md"}:
        return data
    # The source checkout includes the film. The runtime ships the poster alone.
    start, end = b"<!-- source-film -->", b"<!-- /source-film -->"
    if data.count(start) != 1 or data.count(end) != 1 or data.index(start) > data.index(end):
        raise ValueError(f"Missing or ambiguous film section in {name}")
    before, _, rest = data.partition(start)
    section, _, after = rest.partition(end)
    poster = b"![Pixeloop](./assets/pixeloop.jpg)"
    result = before + poster + after
    if b"assets/pixeloop.mp4" not in section or b"assets/pixeloop.mp4" in result:
        raise ValueError(f"Invalid film links in {name}")
    return result


def check_file(name, size, read, *, npm=False):
    data = npm_content(name) if npm else (ROOT / name).read_bytes()
    if size != len(data) or read() != data:
        raise ValueError(f"File differs from source: {name}")


def verify_zip(archive, source):
    with Path(archive).open("rb") as raw, zipfile.ZipFile(raw) as bundle:
        if bundle.comment or any(entry.extra or entry.comment for entry in bundle.infolist()):
            raise ValueError("Unexpected ZIP metadata")
        check_names({PREFIX + name for name in source}, bundle.namelist())
        for item in bundle.infolist():
            # A local file header can carry extra fields absent from the central directory.
            raw.seek(item.header_offset + 28)
            if raw.read(2) != bytes(2):
                raise ValueError(f"Unexpected local ZIP metadata: {item.filename}")
            name = item.filename[len(PREFIX):]
            if item.external_attr >> 16 != mode(name):
                raise ValueError(f"Unexpected file mode: {name}")
            check_file(name, item.file_size, lambda: bundle.read(item))


def verify_npm(archive, runtime):
    # Gzip names, comments and extra fields can leak the build machine's paths.
    with Path(archive).open("rb") as raw:
        header = raw.read(10)
        if (len(header) != 10 or header[:3] != b"\x1f\x8b\x08"
                or header[3] & 0x1c):
            raise ValueError("Unexpected gzip header or metadata")
    with tarfile.open(archive, "r:gz") as bundle:
        check_names({"package/" + name for name in runtime}, bundle.getnames())
        for item in bundle.getmembers():
            if not item.isfile() or item.linkname:
                raise ValueError(f"Unexpected package entry: {item.name}")
            if item.uid or item.gid or item.uname or item.gname:
                raise ValueError(f"Unexpected package owner: {item.name}")
            name = item.name[len("package/"):]
            if item.pax_headers or item.mode != (mode(name) & 0o777):
                raise ValueError(f"Unexpected metadata or mode: {name}")
            with bundle.extractfile(item) as stream:
                check_file(name, item.size, stream.read, npm=True)


def mode(name):
    return 0o100755 if name in EXECUTABLES else 0o100644


def build(out, version, source):
    if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?", version):
        raise ValueError("Invalid release version")
    out.mkdir(parents=True, exist_ok=True)
    target = out / f"Pixeloop-{version}-GitHub.zip"
    with tempfile.TemporaryDirectory(dir=out) as temp:
        archive = Path(temp) / target.name
        with zipfile.ZipFile(archive, "w") as bundle:
            for name in sorted(source):
                item = zipfile.ZipInfo(PREFIX + name, date_time=(1980, 1, 1, 0, 0, 0))
                item.create_system = 3
                item.external_attr = mode(name) << 16
                bundle.writestr(item, (ROOT / name).read_bytes(), zipfile.ZIP_DEFLATED, compresslevel=9)
        verify_zip(archive, source)
        archive.replace(target)
    return target


def build_npm(out, runtime):
    out = out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as temp:
        stage = Path(temp) / "package"
        for name in sorted(runtime):
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            if name in {"README.md", "README.zh-CN.md"}:
                target.write_bytes(npm_content(name))
            else:
                shutil.copyfile(ROOT / name, target)
            target.chmod(mode(name) & 0o777)
        subprocess.run(["npm", "pack", "--offline", "--ignore-scripts", "--silent",
                        "--pack-destination", temp], cwd=stage, check=True)
        archive, = Path(temp).glob("*.tgz")
        verify_npm(archive, runtime)
        return archive.replace(out / archive.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--out", type=Path, default=ROOT / "dist")
    action.add_argument("--verify", type=Path, metavar="ZIP")
    action.add_argument("--pack-npm", type=Path, metavar="DIRECTORY")
    action.add_argument("--verify-npm", type=Path, metavar="TGZ")
    args = parser.parse_args()
    package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    source, runtime = inventory()
    if args.pack_npm:
        archive = build_npm(args.pack_npm, runtime)
    elif args.verify_npm:
        archive = args.verify_npm
        verify_npm(archive, runtime)
    elif args.verify:
        archive = args.verify
        verify_zip(archive, source)
    else:
        archive = build(args.out, package["version"], source)
    print(hashlib.sha256(archive.read_bytes()).hexdigest(), " ", archive.name, sep="")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, subprocess.CalledProcessError, zipfile.BadZipFile, tarfile.TarError) as error:
        raise SystemExit(f"Release check failed: {error}") from error
