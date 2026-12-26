import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

export class CaptureConnectionError extends Error {}
export class CaptureTimeout extends CaptureConnectionError {}

// One claim per render, even when several shards fail at once. Only callers
// with idempotent output boundaries may opt in to replay.
export function captureRecovery({canRetry,onRetry}={}){
  let claimed=false;
  return {
    get used(){return claimed;},
    async claim(error,signal,part){
      signal.throwIfAborted();
      if(claimed||!(error instanceof CaptureConnectionError))return false;
      claimed=true;
      if(canRetry&&!await canRetry())return false;
      signal.throwIfAborted();
      await onRetry?.(part);
      signal.throwIfAborted();
      return true;
    },
  };
}

// A screenshot reads the current frozen frame. Retry that read once before
// the original deadline, without replaying drawing, encoding or file writes.
export function captureCall(call,signal,budget=60000){
  return async (method,params,options)=>{
    if(method!=='Page.captureScreenshot'||options?.timeout!==undefined)return call(method,params,options);
    const start=performance.now(),request=options?.signal??signal;
    try{
      return await call(method,params,{signal:request,timeout:Math.min(15000,budget/2)});
    }catch(error){
      const remaining=budget-(performance.now()-start);
      if(!(error instanceof CaptureTimeout)||remaining<=0||request?.aborted)throw error;
      return call(method,params,{signal:request,timeout:remaining});
    }
  };
}

const disconnected = () => new CaptureConnectionError('Chromium 渲染连接已关闭。');

// A shared control socket outlives the first render. Only the handshake
// observes its caller's signal. Each page socket follows its own render.
export async function connectSocket(url, signal, { shared = false, timeoutMs = 10000 } = {}) {
  signal.throwIfAborted();
  const socket = new WebSocket(url);
  const pending = new Map();
  let sequence = 0;
  let onEvent;
  let closed = false;
  const abort = () => close(signal.reason);
  function close(reason = disconnected()) {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', abort);
    for (const call of pending.values()) call.reject(reason);
    pending.clear();
    socket.close();
  }
  const handshake = new AbortController();
  const watch = { signal: handshake.signal };
  let timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new CaptureConnectionError('Chromium 连接超时。')), timeoutMs);
      socket.addEventListener('open', resolve, watch);
      socket.addEventListener('close', () => reject(disconnected()), watch);
      socket.addEventListener('error', () => reject(disconnected()), watch);
      signal.addEventListener('abort', () => reject(signal.reason), watch);
    });
    signal.throwIfAborted();
    if (socket.readyState !== WebSocket.OPEN) throw disconnected();
  } catch (error) {
    close(error);
    throw error;
  } finally {
    handshake.abort();
    clearTimeout(timer);
  }
  socket.addEventListener('close', () => close());
  socket.addEventListener('error', () => close());
  if (!shared) signal.addEventListener('abort', abort, { once: true });
  socket.addEventListener('message', message => {
    if (closed) return;
    let packet;
    try { packet = JSON.parse(message.data); } catch { close(); return; }
    if (packet?.method) { onEvent?.(packet); return; }
    const call = pending.get(packet?.id);
    if (!call) return;
    if (packet.error) call.reject(new Error(packet.error.message));
    else call.resolve(packet.result);
  });
  return {
    onEvent(handler) { onEvent = handler; },
    close,
    call(method, params = {}, { signal: request, timeout = shared ? timeoutMs : 60000 } = {}) {
      return new Promise((resolve, reject) => {
        request?.throwIfAborted();
        if (closed || socket.readyState !== WebSocket.OPEN) { reject(disconnected()); return; }
        const id = ++sequence;
        const cancel = () => finish(reject, request.reason);
        const timer = timeout ? setTimeout(() => {
          finish(reject, new CaptureTimeout('Chromium 操作超时 (' + method + ')。'));
        }, timeout) : null;
        function finish(done, value) {
          if (!pending.delete(id)) return;
          clearTimeout(timer);
          request?.removeEventListener('abort', cancel);
          done(value);
        }
        pending.set(id, {
          resolve: value => finish(resolve, value),
          reject: error => finish(reject, error),
        });
        request?.addEventListener('abort', cancel, { once: true });
        try { socket.send(JSON.stringify({ id, method, params })); }
        catch (error) { finish(reject, error); }
      });
    },
  };
}

// Only called for a child launched with a disposable user-data directory.
export async function stopBrowser(browser, graceMs = 3000) {
  if (!browser?.pid || browser.exitCode !== null || browser.signalCode) return;
  const timer = new AbortController();
  const exited = once(browser, 'close').then(() => true, () => false);
  try {
    browser.kill();
    if (await Promise.race([exited, delay(graceMs, false, { signal: timer.signal })])) return;
    if (browser.exitCode === null && !browser.signalCode) browser.kill('SIGKILL');
    await Promise.race([exited, delay(graceMs, false, { signal: timer.signal })]);
  } finally {
    timer.abort();
  }
}
