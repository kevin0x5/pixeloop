import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { CaptureConnectionError, captureCall, connectSocket, stopBrowser } from '../runtime/capture-connection.mjs';

function mockSocket(t, open = true) {
  const saved = globalThis.WebSocket;
  let socket;
  globalThis.WebSocket = class extends EventTarget {
    static OPEN = 1;
    constructor() {
      super();
      socket = this;
      this.readyState = 0;
      if (open) queueMicrotask(() => {
        this.readyState = 1;
        this.dispatchEvent(new Event('open'));
      });
    }
    send(data) { this.last = JSON.parse(data); }
    reply(id) {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id, result: id }) }));
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.dispatchEvent(new Event('close'));
    }
  };
  t.after(() => { globalThis.WebSocket = saved; });
  return () => socket;
}

test('a stalled browser handshake is closed on timeout and on cancellation', async t => {
  const socket = mockSocket(t, false);
  const abort = new AbortController();
  await assert.rejects(connectSocket('test', abort.signal, {timeoutMs: 10}), CaptureConnectionError);
  assert.equal(socket().readyState, 3);
  const pending = connectSocket('test', abort.signal);
  abort.abort();
  await assert.rejects(pending, {name:'AbortError'});
  assert.equal(socket().readyState, 3);
});

test('each pooled request has its own deadline and ignores late replies', async t => {
  const socket = mockSocket(t);
  const owner = new AbortController();
  const control = await connectSocket('test', owner.signal, {shared:true});
  owner.abort();
  await assert.rejects(control.call('Target.createTarget', {}, {timeout:10}), CaptureConnectionError);
  const next = new AbortController();
  const stopped = control.call('Target.createTarget', {}, {signal:next.signal});
  next.abort();
  await assert.rejects(stopped, {name:'AbortError'});
  const done = control.call('Target.createTarget');
  socket().reply(1);
  socket().reply(2);
  socket().reply(3);
  assert.equal(await done, 3);
  control.close();
});

test('page shutdown rejects every pending frame, including on a lost connection', async t => {
  const socket = mockSocket(t);
  for (const lost of [true, false]) {
    const abort = new AbortController();
    const page = await connectSocket('test', abort.signal);
    const results = Promise.allSettled([page.call('Page.navigate'), page.call('Runtime.evaluate')]);
    if (lost) socket().close();
    else abort.abort();
    for (const result of await results) {
      assert.equal(result.status, 'rejected');
      if (lost) assert.ok(result.reason instanceof CaptureConnectionError);
      else assert.equal(result.reason.name, 'AbortError');
    }
    await assert.rejects(page.call('Page.navigate'), CaptureConnectionError);
  }
});

test('a stuck child browser cannot prevent the renderer shutting down', async () => {
  for (const stuck of [true, false]) {
    const child = Object.assign(new EventEmitter(), {pid: 1, exitCode:null, signalCode:null});
    const calls = [];
    child.kill = (signal = 'SIGTERM') => {
      calls.push(signal);
      if (!stuck || signal === 'SIGKILL') {
        child.signalCode = signal;
        child.emit('close');
      }
    };
    await stopBrowser(child, 10);
    await stopBrowser(child, 10);
    assert.deepEqual(calls, stuck ? ['SIGTERM', 'SIGKILL'] : ['SIGTERM']);
  }
});

test('a single stalled screenshot retries the same read and ignores its late reply',async t=>{
  const socket=mockSocket(t);
  const abort=new AbortController();
  const control=await connectSocket('test',abort.signal);
  t.after(()=>control.close());
  const call=captureCall(control.call,abort.signal,160);
  const send=socket().send.bind(socket());
  socket().send=data=>{
    send(data);
    if(socket().last.id===2){
      socket().reply(1);
      socket().reply(2);
    }
  };
  const params={format:'png'};
  assert.equal(await call('Page.captureScreenshot',params),2);
  assert.deepEqual(socket().last.params,params);
  await assert.rejects(call('Runtime.evaluate',{}, {timeout:5}),CaptureConnectionError);
  assert.equal(socket().last.id,3);
  const pending=call('Page.captureScreenshot',params);
  abort.abort();
  await assert.rejects(pending);
  assert.equal(socket().last.id,4);
});
