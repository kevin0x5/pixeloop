import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { detectSilences, jumpCutSilence } from '../runtime/footage-enhance.mjs';
import { availableChromium, detectHardwareEncoders } from '../runtime/composition-render.mjs';
import { openStudio, renderHtmlToAlphaVideo, renderHtmlToImage, renderHtmlToVideo } from '../runtime/sdk.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';

const exec = promisify(execFile);

test('实拍口播静音气口自动剪除（Jump-Cut）+ EBU R128 广播级响度归一化 + 网关安全', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-jumpcut-'));
  try {
    // Synthesize a 4.5s clip: 1s tone + 1.5s pure silence + 1s tone + 1s silence
    const clip = join(root, 'talk.mp4');
    await exec('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'color=c=#081020:s=320x180:r=24:d=4.5',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.0',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=1.5',
      '-f', 'lavfi', '-i', 'sine=frequency=520:duration=1.0',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=1.0',
      '-filter_complex', '[1:a]aformat=sample_rates=48000:channel_layouts=stereo[a1];[3:a]aformat=sample_rates=48000:channel_layouts=stereo[a3];[a1][2:a][a3][4:a]concat=n=4:v=0:a=1[a]',
      '-map', '0:v:0', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', clip,
    ]);

    const analysis = await detectSilences({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', input: clip, noiseDb: -30, minSilence: 0.4, pad: 0.05 });
    assert.ok(analysis.silences.length >= 2, 'should detect both silence pauses');
    assert.ok(analysis.removedSeconds >= 1.8, `expected >= 1.8s trimmed, got ${analysis.removedSeconds}`);

    const out = join(root, 'tight.mp4');
    const cut = await jumpCutSilence({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', input: clip, output: out, noiseDb: -30, minSilence: 0.4, pad: 0.05, normalizeLoudness: true });
    assert.equal(cut.normalizedLoudness, true);
    assert.ok((await stat(out)).size > 1000);
    assert.ok(cut.keptDuration < 2.8);

    // Desktop gateway security checks for alpha & jump-cut routes
    const gateway = desktopFetch({ ready: Promise.reject(new Error('offline')), token: 't' });
    const pid = '11111111-1111-4111-8111-111111111111';
    const aid = '22222222-2222-4222-8222-222222222222';
    for (const route of [`/api/compositions/${pid}/render-alpha`, `/api/compositions/${pid}/jump-cut`]) {
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, { method: 'POST', body: '{}' }))).status, 403);
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, {
        method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
      }))).status, 503);
    }
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${pid}/alpha/${aid}/overlay.mov`)}`))).status, 503);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('原生 Chromium 实测：WAAPI/CSS 零改写自动接管 + 硬件编码探测 + ProRes 4444/WebM 透明通道视频 + Headless SDK', {
  skip: !process.env.PIXELOOP_TEST_NATIVE || !availableChromium(),
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-leader-'));
  try {
    const hw = await detectHardwareEncoders('ffmpeg');
    assert.ok(Array.isArray(hw.encoders));

    // 1. Pure CSS @keyframes / WAAPI HTML with ZERO window.pixeloopFrame()!
    const waapiHtml = `<!doctype html><html><head><style>
      html,body{margin:0;width:640px;height:360px;overflow:hidden;display:grid;place-items:center;font-family:sans-serif}
      @keyframes slideIn{from{transform:translateX(-180px);opacity:0.2}to{transform:translateX(180px);opacity:1}}
      .badge{padding:18px 34px;border-radius:999px;background:#38bdf8;color:#041020;font-size:32px;font-weight:800;animation:slideIn 2s linear forwards}
    </style></head><body><div class="badge">PIXELOOP ALPHA</div></body></html>`;

    // 2. Render transparent WebM VP9 Alpha overlay directly via Headless SDK (zero window.pixeloopFrame!)
    const alphaWebm = join(root, 'overlay.webm');
    const webmRes = await renderHtmlToAlphaVideo({
      html: waapiHtml, output: alphaWebm, width: 640, height: 360, fps: 12, duration: 1, codec: 'webm-alpha',
    });
    assert.equal(webmRes.codec, 'webm-alpha');
    assert.equal(webmRes.hasAlpha, true);
    assert.ok((await stat(alphaWebm)).size > 1000);

    // 3. Render Apple ProRes 4444 (.mov, yuva444p10le) overlay via Headless SDK
    const alphaMov = join(root, 'overlay.mov');
    const movRes = await renderHtmlToAlphaVideo({
      html: waapiHtml, output: alphaMov, width: 640, height: 360, fps: 12, duration: 1, codec: 'prores4444',
    });
    assert.equal(movRes.codec, 'prores4444');
    assert.equal(movRes.hasAlpha, true);
    assert.match(movRes.pixFmt, /yuva444/);

    // 4. Hardware-accelerated (if-possible) MP4 render + one-shot still via SDK
    const mp4Out = join(root, 'hw.mp4');
    const mp4Res = await renderHtmlToVideo({
      html: waapiHtml, output: mp4Out, width: 640, height: 360, fps: 24, duration: 1, quality: 'draft', hardwareAcceleration: 'if-possible',
    });
    assert.equal(mp4Res.checks.decode, true);
    assert.equal(mp4Res.checks.frames, 24);

    const pngOut = join(root, 'waapi.png');
    const pngRes = await renderHtmlToImage({ html: waapiHtml, output: pngOut, width: 640, height: 360, at: 0.5, format: 'png', scale: 2, transparent: true });
    assert.equal(pngRes.width, 1280);
    assert.equal(pngRes.transparent, true);

    // 5. openStudio SDK session lifecycle
    const studio = openStudio({ dataDir: join(root, 'studio') });
    try {
      const doc = await studio.doctor();
      assert.equal(doc.ready, true);
      assert.ok(doc.hardwareEncoders);
    } finally {
      await studio.close();
    }

    t.diagnostic(JSON.stringify({
      hwEncoders: hw.encoders,
      mp4Encoder: mp4Res.checks.encoder,
      movPixFmt: movRes.pixFmt,
      webmPixFmt: webmRes.pixFmt,
    }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
