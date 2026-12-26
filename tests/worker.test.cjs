// No network or live browser. These tests exercise the actual worker message listener.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const worker = readFileSync(join(__dirname, '..', 'worker.js'), 'utf8');
const home = 'https://www.youtube.com/';
const watch = home + 'watch?v=sample';

async function attempt({ sender = {}, tab = {}, focused = true, state = 'normal',
                         cancelAt, moved, unarmed, switched } = {}) {
  const source = { id: 21, windowId: 2, active: true, url: watch, ...tab };
  const from = { id: 'test', frameId: 0, documentId: 'doc', url: home, tab: source, ...sender };
  const calls = [], events = [];
  let receive, measurements = 0;
  const chrome = {
    runtime: { id: 'test', onMessage: { addListener(fn) { receive = fn; } } },
    windows: { async get(id) { assert.equal(id, 2); return { focused, state }; } },
    tabs: {
      async get(id) { assert.equal(id, source.id); return source; },
      async query() { return [{ id: source.active && !(switched && measurements) ? 21 : 30 }]; },
      async sendMessage(id, msg, opts) {
        assert.equal(id, source.id);
        assert.equal(opts.documentId, from.documentId);
        assert.equal(msg.job, 12);
        assert.equal(msg.kind, 'measure');
        if (++measurements === cancelAt) return null;
        return { x: moved && measurements === 3 ? 25 : 17, y: 99, armed: msg.arm && !unarmed };
      }
    },
    debugger: {
      async attach(ref) { calls.push(['attach', ref.tabId]); },
      async sendCommand(ref, method, params) { events.push([ref.tabId, method, params]); },
      async detach(ref) { calls.push(['detach', ref.tabId]); }
    }
  };
  runInNewContext(worker, { chrome });
  const result = await new Promise(resolve => {
    if (receive({ kind: 'activate', job: 12 }, from, resolve) !== true) resolve(null);
  });
  return { calls, events, result, measurements };
}

for (const [name, options, keyboard] of [
  ['home to watch in the same document', {}, false],
  ['current URL absent on a direct visit', { sender: { url: watch }, tab: { url: undefined } }, false],
  ['background window', { focused: false }, false],
  ['background tab', { tab: { active: false } }, true],
  ['minimized window', { state: 'minimized', focused: false }, true]
]) {
  test(name, async () => {
    const { calls, result, events, measurements } = await attempt(options);
    assert.equal(result?.status, 'sent');
    assert.equal(result.stable, true);
    assert.equal(measurements, 3);
    assert.deepEqual(calls, [['attach', 21], ['detach', 21]]);
    const action = keyboard ? 'Input.dispatchKeyEvent' : 'Input.dispatchMouseEvent';
    const types = keyboard ? ['keyDown', 'keyUp'] : ['mousePressed', 'mouseReleased'];
    assert.deepEqual(events.map(([id, method, p]) => [id, method, p.type]),
                     types.map(type => [21, action, type]));
    for (const [, , p] of events) {
      if (keyboard) {
        assert.equal(p.key, 'Enter');
        assert.equal(p.windowsVirtualKeyCode, 13);
      } else {
        assert.deepEqual([p.button, p.x, p.y], ['left', 17, 99]);
      }
    }
  });
}

for (const [name, options] of [
  ['left watch for home', { sender: { url: watch }, tab: { url: home } }],
  ['no watch URL', { tab: { url: undefined } }],
  ['wrong origin', { sender: { url: 'https://www.youtube.com.example.org/' } }],
  ['wrong extension', { sender: { id: 'other' } }],
  ['subframe', { sender: { frameId: 1 } }],
  ['no document', { sender: { documentId: null } }],
  ['frozen', { tab: { frozen: true } }],
  ['discarded', { tab: { discarded: true } }],
  ['first check failed', { cancelAt: 1 }],
  ['second check failed', { cancelAt: 2 }],
  ['final check failed', { cancelAt: 3 }],
  ['active tab changed', { switched: true }],
  ['button moved', { moved: true }],
  ['button not focused', { tab: { active: false }, unarmed: true }]
]) {
  test('no input: ' + name, async () => {
    const { calls, events, result } = await attempt(options);
    assert.deepEqual(events, []);
    assert.notEqual(result?.status, 'sent');
    if (calls.length) assert.deepEqual(calls, [['attach', 21], ['detach', 21]]);
  });
}
