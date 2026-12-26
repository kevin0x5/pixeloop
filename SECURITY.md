# Security and privacy

## Local data

Use a separate data directory for each user. Keep it outside version control. Projects can contain briefs, scripts, imported source files, original audio, generated media and previous edits. A project export can disclose more than the rendered movie.

The CLI and standalone studio use `~/.pixeloop` by default. The desktop plugin uses `$DSH_HOME/data/pixeloop`, usually `~/.dsh/data/pixeloop`. Set `PIXELOOP_DATA` to control the location. Keep `setup` output private because it contains paths needed to launch local tools. Review logs before sharing them.

## Network access

- The desktop agent and independent model reviewers use the models configured in the host. The prompt, source material, generated code or review frames may be sent to those providers. Check the host configuration before using private content.
- Automatic narration checks local engines. It does not select an online provider from an installed executable or a saved API key. On macOS the built-in voice is the fallback. Other systems need a configured local engine or an explicitly selected provider.
- `PIXELOOP_TTS_PROVIDER` or the narration request can select a provider. Selecting `edge`, `http-tts` or a remote voice server sends narration text to that service. Set the final endpoint directly. Requests containing prompts or speech text do not follow HTTP redirects.
- Image generation through a configured endpoint sends the prompt and may download an image from a URL returned by the provider. Use only services you trust. Page capture and external links also cause network activity. The capture manifest records the site origin. Screenshots and page text can still reveal confidential data, so inspect them before sharing.
- Treat imported code, interactive pages, templates and editable projects as executable content. Review them before rendering or sharing. Keep a separate browser profile for untrusted work.

## Before sharing

- For playback, share the rendered file. Check the picture and sound for names, private messages and unintended background conversations.
- When sharing an editable project, also review imported files, captions, prior versions and metadata. A detail hidden by a crop can still be in the original image.
- For a source release, follow the [packaging checks](./CONTRIBUTING.md#check-a-release). Review the contents of included files as well as the file list. Archive verification checks that the files match the source.

## Reporting

Keep the studio and MCP server on loopback. For remote MCP access, use a private network, TLS, restricted hosts and origins, and a unique token. Never commit environment files, access keys, personal workspaces or debugging archives.

Report a potential security issue privately to the repository maintainer. Use private vulnerability reporting if enabled. Send the version, affected interface and a minimal example using synthetic data. Leave out credentials, local directories and customer content. Rotate any credential that has already been exposed.
