import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

// Page.navigate may return while the previous document is still active.
// Verify the destination before asking the standalone player to draw a frame.
export async function openSvgStory({ call, evaluate }, filename) {
  const url = new URL(filename, await evaluate('location.origin')).href;
  const { errorText } = await call('Page.navigate', { url });
  assert.ok(!errorText, `Could not load ${filename}: ${errorText}`);
  const deadline = performance.now() + 10_000;
  while (performance.now() < deadline) {
    const ready = await evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`);
    if (ready) {
      assert.equal(await evaluate('document.documentElement.id'), 'px-svg-story', `Unexpected document for ${filename}`);
      assert.equal(await evaluate('typeof window.pixeloopSvgSeek'), 'function', `Missing player in ${filename}`);
      return;
    }
    await delay(20);
  }
  assert.fail(`Timed out loading ${filename}`);
}
