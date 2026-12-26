"""Check the source ZIP without extracting or executing its contents."""

import gzip
import io
import os
import runpy
import stat
import subprocess
import sys
import tarfile
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from scripts import release


class SourceReleaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.code = self.root / "bin/pixeloop-cli.mjs"
        self.code.parent.mkdir()
        self.code.write_bytes(b"code")
        self.files = {"bin/pixeloop-cli.mjs"}
        scoped = patch.object(release, "ROOT", self.root)
        scoped.start()
        self.addCleanup(scoped.stop)

    def test_stable_bytes_and_no_local_files(self):
        first = release.build(self.root / "one", "1.0.0", self.files)
        (self.root / ".env").write_bytes(b"local")
        self.code.touch()
        second = release.build(self.root / "two", "1.0.0", self.files)
        self.assertEqual(first.read_bytes(), second.read_bytes())
        with zipfile.ZipFile(first) as bundle:
            self.assertEqual(bundle.namelist(), ["Pixeloop/bin/pixeloop-cli.mjs"])
            self.assertEqual(stat.S_IMODE(bundle.infolist()[0].external_attr >> 16), 0o755)

    def test_same_names_and_sizes_but_different_source(self):
        archive = release.build(self.root, "1.0.0", self.files)
        self.code.write_bytes(b"edit")
        with self.assertRaisesRegex(ValueError, "differs"):
            release.verify_zip(archive, self.files)

    def test_reject_unexpected_members(self):
        archive = release.build(self.root, "1.0.0", self.files)
        with zipfile.ZipFile(archive, "a") as bundle:
            bundle.writestr("Pixeloop/.env", b"local")
        with self.assertRaisesRegex(ValueError, "unexpected"):
            release.verify_zip(archive, self.files)

    def test_no_symlink_in_the_inventory(self):
        for directory in ["runtime", "test"]:
            (self.root / directory).mkdir()
        (self.root / "package.json").write_bytes(b"{}")
        (self.root / "runtime/test.mjs").symlink_to(self.code)
        with patch.object(release, "SOURCE_ONLY", set()), patch.object(release, "RUNTIME_FILES", {"package.json"}):
            with self.assertRaisesRegex(ValueError, "symbolic link"):
                release.inventory()

    def test_reject_identity_metadata(self):
        archive = self.root / "sample.zip"
        entry = zipfile.ZipInfo("Pixeloop/bin/pixeloop-cli.mjs")
        entry.external_attr = 0o100755 << 16
        entry.extra = bytes.fromhex("757805000101010101")
        with zipfile.ZipFile(archive, "w") as bundle:
            bundle.writestr(entry, b"code")
        with self.assertRaisesRegex(ValueError, "metadata"):
            release.verify_zip(archive, self.files)

    def test_both_runtime_readmes_keep_poster_and_drop_only_film(self):
        for name in ("README.md", "README.zh-CN.md"):
            path = self.root / name
            original = b"title\n<!-- source-film -->assets/pixeloop.mp4<!-- /source-film -->\nbody"
            path.write_bytes(original)
            self.assertEqual(release.npm_content(name), b"title\n![Pixeloop](./assets/pixeloop.jpg)\nbody")
            self.assertEqual(path.read_bytes(), original)
            path.write_bytes(original + b"assets/pixeloop.mp4")
            with self.assertRaises(ValueError):
                release.npm_content(name)

    def test_runtime_does_not_pull_tools_or_models_on_install(self):
        release.check_manifest({
            "scripts": {"dsh:install": "node scripts/dsh-desktop.mjs install"}
        })
        for key in ("dependencies", "optionalDependencies", "peerDependencies",
                    "bundleDependencies", "bundledDependencies"):
            with self.subTest(key=key):
                with self.assertRaisesRegex(ValueError, "dependencies"):
                    release.check_manifest({key: {"fixture": "1.0.0"}})
        for hook in ("preinstall", "install", "postinstall", "prepare",
                     "prepack", "dependencies"):
            with self.subTest(hook=hook):
                with self.assertRaisesRegex(ValueError, "lifecycle"):
                    release.check_manifest({"scripts": {hook: "fixture"}})

    def test_optional_voice_uses_the_runtime_directory(self):
        installer = Path(__file__).resolve().parents[1] / "runtime/mandarin.py"
        custom = self.root / "my voice"
        custom.mkdir()
        # A pre-existing installation must be reused without fetching any data.
        digest = runpy.run_path(str(installer))["DIGEST"]
        (custom / "ready").write_text(digest, encoding="ascii")
        command = [sys.executable, "-I", "-B", str(installer),
                   "install", "--archive", str(self.code)]
        env = dict(os.environ, HOME=str(self.root))
        cases = [
            ([], str(custom), 0),
            ([], "relative", 2),
            (["--home", str(custom)], "relative", 0),
        ]
        for args, directory, expected in cases:
            with self.subTest(directory=directory, args=args):
                env["PIXELOOP_MANDARIN_HOME"] = directory
                result = subprocess.run(
                    command + args, cwd=self.root, env=env,
                    capture_output=True, text=True, timeout=15,
                )
                self.assertEqual(result.returncode, expected, result.stderr)
                if expected == 0:
                    self.assertIn("Already installed", result.stdout)
                else:
                    self.assertIn("absolute path", result.stderr)
        self.assertFalse((self.root / ".local").exists())
        self.assertFalse((self.root / "relative").exists())

    def test_runtime_metadata_and_executable_bits(self):
        archive = self.root / "demo.tgz"
        for label, mode, headers in [
            ("", 0o755, {}),
            ("local-folder", 0o755, {}),
            ("", 0o644, {}),
            ("", 0o755, {"comment": "local-folder"}),
        ]:
            with self.subTest(label=label, mode=mode, headers=headers):
                with (
                    archive.open("wb") as output,
                    gzip.GzipFile(label, "wb", fileobj=output) as stream,
                ):
                    with tarfile.open(fileobj=stream, mode="w|") as tar:
                        item = tarfile.TarInfo("package/bin/pixeloop-cli.mjs")
                        item.size = 4
                        item.mode = mode
                        item.pax_headers = headers
                        tar.addfile(item, io.BytesIO(b"code"))
                if label or headers or mode != 0o755:
                    with self.assertRaisesRegex(ValueError, "metadata"):
                        release.verify_npm(archive, self.files)
                else:
                    release.verify_npm(archive, self.files)
