import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const installer=fileURLToPath(new URL('../runtime/install-speech.py',import.meta.url));

test('switching verified weights is opt-in, recoverable and keeps one model',
  {skip:process.platform==='win32'},()=>{
    // Run the actual installer on a tiny local fixture. No compiler, network,
    // downloaded weights or access to the user's installation are needed.
    const result=execFileSync('python3',['-I','-B','-c',String.raw`
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import runpy
import sys
from hashlib import sha256

manage = runpy.run_path(sys.argv[1])["manage"]
g = manage.__globals__
def sha(b):
    return sha256(b).hexdigest()

def fails(fn):
    try:
        fn()
    except (SystemExit, OSError):
        return
    raise AssertionError("unexpected success")

with TemporaryDirectory() as temp:
    home = Path(temp)/"local"
    home.mkdir(mode=0o700)
    g.update(HOME=home, OPENAI_LICENSE_SHA=sha(b"notice"),
             MODELS={n: (n, sha(n.encode()), len(n)) for n in ("tiny", "base")})
    for name in g["FILES"]:
        (home/name).write_bytes(b"notice")
        (home/name).chmod(0o600)
    (home/"tiny.bin").write_bytes(b"tiny")
    (home/"tiny.bin").chmod(0o600)
    g["manifest"](home, dict(format="pixeloop-speech-v1", reader=sha(b"notice"),
        wrapper=g["digest"](g["READER"]), source=g["SOURCE_SHA"], model=sha(b"tiny")))
    previous = (home/"install.json").read_bytes()

    # The previous reader stays usable until its new binary is verified.
    old = g["installed"]()[0]
    old["wrapper"] = g["PREVIOUS_WRAPPER"]
    g["manifest"](home, old)
    def compile_local(work, target):
        target.write_bytes(b"reader2")
        target.chmod(0o700)
    replace = Path.replace
    def interrupted(src, dst):
        if dst == home/"install.json" and (home/"reader").read_bytes() == b"reader2":
            raise OSError("interrupted")
        return replace(src, dst)

    with patch.dict(g, download=lambda *a: None, extract=lambda *a: None, compile_reader=compile_local):
        manage("status", None)
        assert (home/"reader").read_bytes() == b"notice"
        with patch.object(Path, "replace", interrupted):
            fails(lambda: manage("install", None))
        assert "upgrade" in g["installed"]()[0]
        manage("status", None)
        manage("install", None)
        assert g["installed"]()[0]["reader"] == sha(b"reader2")
        assert "upgrade" not in g["installed"]()[0]
        assert (home/"tiny.bin").read_bytes() == b"tiny"
        (home/"reader").write_bytes(b"tampered")
        fails(lambda: manage("install", None))
        (home/"reader").write_bytes(b"notice")
        (home/"install.json").write_bytes(previous)

    def fetch(args, **kwargs):
        assert args[0] == "/usr/bin/curl" and args[-1] == "base"
        assert args[args.index("--max-filesize")+1] == "4"
        Path(args[args.index("-o")+1]).write_bytes(payload)

    with patch("subprocess.run", side_effect=fetch) as calls:
        manage("status", None)
        manage("install", None)
        assert not calls.called
        payload = b"fake"
        fails(lambda: manage("install", "base"))
        assert (home/"install.json").read_bytes() == previous
        assert not (home/"base.bin").exists()
        payload = b"base"
        with patch.object(Path, "replace", side_effect=OSError("interrupted")):
            fails(lambda: manage("install", "base"))
        assert (home/"install.json").read_bytes() == previous
        assert (home/"tiny.bin").read_bytes() == b"tiny"
        manage("install", "base")
        manage("install", None)
        assert calls.call_count == 2
        assert g["installed"]()[1:] == ("base", {"base"})
        (home/"tiny.bin").symlink_to(home/"base.bin")
        fails(lambda: manage("remove", None))
        (home/"tiny.bin").unlink()
        (home/"base.bin").write_bytes(b"fake")
        fails(lambda: manage("status", None))
        manage("remove", None)
        assert not home.exists()
`,installer],{encoding:'utf8'});
    assert.match(result,/Ready: tiny/);
    assert.match(result,/Ready: base/);
  });
