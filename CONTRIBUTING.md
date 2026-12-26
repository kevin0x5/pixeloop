# Contributing to Pixeloop

## Try a change

Use Node.js 22.18 or newer. The runtime has no npm dependencies. The release tests use Python 3 to inspect ZIP files. Run these commands from a source checkout on macOS or Linux.

```sh
export PIXELOOP_DATA="$PWD/.pixeloop"
node bin/pixeloop-cli.mjs doctor
npm run test:release
npm test
```

The first command isolates your local work. A failed tool check can mean a renderer is missing. See the [setup guide](./REFERENCE.md) for browser, media and Python requirements. The desktop host has a separate library. Use a temporary profile for integration tests.

For changes to video, audio or timing, run `npm run test:native` with Chromium, FFmpeg and FFprobe installed. Check actual frames and sound at the affected times. Run the relevant [UI checks](./VALIDATION.md) for interface changes. List skipped checks and the reason in your pull request.

## Submit a change

- Describe a reproducible problem, the expected result and the fix. Include a small regression test with synthetic inputs.
- Keep preview, download and local export independent of model calls. Check that an unreviewed preview cannot be mistaken for an approved render.
- Keep personal projects, keys, logs, local paths and generated media out of the diff. Document the origin and license of any new asset or dependency in [NOTICE.md](./NOTICE.md).
- Report sensitive issues privately as described in [SECURITY.md](./SECURITY.md).

## Check a release

Use a clean commit, Python 3.9+ and a fresh output directory. Review the tracked files and any history you intend to publish. Check comments, tests, media metadata and screenshots for local identifiers, internal links and private examples. Keep license and attribution notices intact.

Run from the repository root.

```sh
python3 -m unittest discover -s test -p 'test_release.py'
python3 scripts/release.py
python3 scripts/release.py --verify dist/*-GitHub.zip
python3 scripts/release.py --pack-npm dist
python3 scripts/release.py --verify-npm dist/*.tgz
```

The ZIP includes the source, tests and introduction film. The npm package contains the runtime and guides. Use the verified tarball for distribution. The packaging script replaces the video links in both READMEs with the bundled cover in a temporary directory, leaving the checkout untouched. Use the source checkout to play the film or run tests. Verification compares names and file contents to the checkout. In Git it also checks the tracked file list and requires a clean revision. Review any new tracked file before committing, especially executable code. Record the printed SHA-256 with the release. These commands do not publish anything.
