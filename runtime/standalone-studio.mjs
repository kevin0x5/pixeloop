import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { Store } from './store.mjs';
import { Renderer } from './render.mjs';
import { NativeComposition } from './native-composition.mjs';
import { createHttp } from './http.mjs';

// Standalone local Pixeloop Web Studio — works with any AI agent or browser without requiring a specific desktop host.
export async function startStandaloneStudio({ dataRoot, port = 4381 } = {}) {
  const root = resolve(dataRoot ?? process.env.PIXELOOP_DATA ?? join(homedir(), '.pixeloop'));
  const store = new Store(root);
  try {
    const renderer = new Renderer(root);
    const compositions = new NativeComposition({
      root: join(root, 'native-compositions'),
      ffmpeg: renderer.ffmpeg,
      ffprobe: renderer.ffprobe,
      python: renderer.python,
    });
    const transport = createHttp(store, renderer, null, port, null, null, compositions);
    const url = await transport.ready;
    let closing;
    return {
      url,
      root,
      token: transport.token,
      compositions,
      close() {
        return closing ??= (async () => {
          try {
            await new Promise(resolveClose => {
              transport.server.close(() => resolveClose());
              transport.server.closeAllConnections?.();
            });
            await compositions.close();
          } finally {
            store.close();
          }
        })();
      },
    };
  } catch (error) {
    store.close();
    throw error;
  }
}
