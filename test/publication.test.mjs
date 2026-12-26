import test from 'node:test';
import assert from 'node:assert/strict';
import { templateCatalog } from '../runtime/templates.mjs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = fileURLToPath(new URL('../', import.meta.url));
const readJSON = async name => JSON.parse(await readFile(join(base, name), 'utf8'));

test('template examples contain editable text and no private records or media references', async () => {
  const { templates } = await readJSON('runtime/template-examples.json');
  assert.deepEqual(templates.map(x => x.id).sort(), templateCatalog().map(x => x.id).sort());
  for (const entry of templates) {
    assert.deepEqual(Object.keys(entry).sort(), ['id', 'sample']);
    assert.ok(entry.sample.title.trim() && entry.sample.brief.trim());
    if (entry.sample.fields?.path != null) assert.match(entry.sample.fields.path, /^[a-z-]+$/);
    assert.doesNotMatch(JSON.stringify(entry.sample), /"(?:projectId|versionId|sessionId|jobId|token|filePath|homeDir)"\s*:|\.mp4\b/i);
  }
  const { files } = await readJSON('package.json');
  assert.ok(files.includes('runtime/template-examples.json'));
  const docker = await readFile(join(base, 'Dockerfile'), 'utf8');
  assert.match(docker, /COPY .*runtime\/template-examples\.json/);
  for (const input of [...files, docker]) assert.doesNotMatch(input, /acceptance\/|\.mp4\b/i);
});

test('both packages include the local build context rules and no prebuilt image', async () => {
  const {files} = await readJSON('package.json');
  for (const name of ['Dockerfile', '.dockerignore']) assert.ok(files.includes(name));
  const rules = (await readFile(join(base,'.dockerignore'), 'utf8')).split(/\r?\n/)
    .map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  assert.equal(rules[0], '**');
  const docker = await readFile(join(base,'Dockerfile'), 'utf8');
  for (const [, inputs] of docker.matchAll(/^COPY (.+) \S+$/gm)) {
    for (const input of inputs.split(/\s+/)) assert.ok(rules.includes('!' + input), input);
  }
  assert.doesNotMatch(docker, /(?:pip|npm)\s+(?:install|ci)\b|(?:mandarin|install-speech)\.py\s+install/);
  assert.doesNotMatch(files.join('\n'), /\.(?:tgz|tar|zip|onnx|whl|dylib|so|exe|bin)$/im);
});

test('voice installation stays opt-in and the release covers the optional components',async()=>{
  const {files,scripts}=await readJSON('package.json');
  assert.ok(files.includes('NOTICE.md'));
  for(const hook of ['preinstall','install','postinstall'])assert.equal(scripts[hook],undefined);
  for(const script of Object.values(scripts))assert.doesNotMatch(script,/mandarin\.py\s+install/);
  const adapter = await readFile(join(base, 'runtime/mandarin.mjs'), 'utf8');
  assert.doesNotMatch(adapter, /['"]install['"]|fetch\(|https?:\/\//);
  for(const name of files)assert.doesNotMatch(name,/\.(?:onnx|bin|fst|dylib|so|dll|whl|bz2)$|espeak-ng-data/i);
  const notice=await readFile(join(base,'NOTICE.md'),'utf8');
  const installer=await readFile(join(base,'runtime/mandarin.py'),'utf8');
  const version=installer.match(/sherpa-onnx==([\d.]+)/)[1];
  for(const name of ['macOSSonoma.pdf','Kokoro-82M-v1.1-zh','sherpa-onnx/blob/v'+version+'/LICENSE',
      'espeak-ng-data','GPLv3','ONNX Runtime','NumPy','piper1-gpl','edge-tts'])
    assert.ok(notice.includes(name),name);
});

test('speech downloads are explicit, pinned and covered by component notices',async()=>{
  const {files,scripts}=await readJSON('package.json');
  assert.ok(files.includes('runtime/speech-reader.cpp'));
  assert.ok(!Object.values(scripts).some(cmd=>cmd.includes('install-speech.py install')));
  const source=await readFile(join(base,'runtime/install-speech.py'),'utf8');
  const adapter=await readFile(join(base,'runtime/local-speech.mjs'),'utf8');
  const notice=await readFile(join(base,'NOTICE.md'),'utf8');
  const pins=[...source.matchAll(/^(?:MODEL|BASE|SOURCE)_SHA = "([a-f0-9]{64})"/gm)];
  assert.equal(pins.length,3);
  for(const [,pin] of pins)assert.ok(adapter.includes(pin));
  for(const name of ['openai/whisper#license','whisper.cpp/blob/v1.9.6/LICENSE','ggml-tiny-q5_1.bin','ggml-base-q5_1.bin',
      'LICENSE.whisper','LICENSE.ggml','LICENSE.yarn'])assert.ok(notice.includes(name),name);
  assert.doesNotMatch(adapter,/install-speech|fetch\(|https?:\/\//);
});
