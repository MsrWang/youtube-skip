// Exercise the actual content script. Requests are not real input or proof of a skip.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const script = readFileSync(join(__dirname, '..', 'skip.js'), 'utf8');

function page(path = '/watch?v=one') {
  const location = new URL(path, 'https://www.youtube.com');
  const visible = { isConnected: true, offsetWidth: 50, offsetHeight: 20, checkVisibility: () => true };
  const video = { ...visible, currentSrc: 'blob:ad', currentTime: 5, duration: 31, readyState: 4 };
  const button = {
    ...visible, innerText: '跳过',
    closest: selector => selector.includes('.ytp-ad-module') ? button : null,
    matches: selector => selector === ':disabled' && button.disabled,
    getBoundingClientRect: () => ({ left: 15, top: 10, width: 50, height: 20 }),
    contains: node => node === button
  };
  const player = {
    isConnected: true, ad: true, matches: () => player.ad,
    contains: node => node === button,
    querySelectorAll: selector => selector === 'video' ? [video] : [button]
  };
  const listeners = new Map();
  const document = {
    getElementById: id => id === 'movie_player' ? player : null,
    elementFromPoint: () => button, hasFocus: () => false,
    addEventListener: (event, fn) => listeners.set(event, fn)
  };
  const requests = [], reports = [];
  let now = 0, poll, interval, receive, reply;
  const runtime = {
    id: 'test', onMessage: { addListener(fn) { receive = fn; } },
    async sendMessage(msg) {
      if (msg.kind === 'result') { reports.push(msg); return; }
      requests.push(msg);
      return new Promise((resolve, reject) => {
        reply = value => value instanceof Error ? reject(value) : resolve(value);
      });
    }
  };
  runInNewContext(script, {
    chrome: { runtime }, document, window: { addEventListener() {}, removeEventListener() {} },
    location, URLSearchParams, innerWidth: 900, innerHeight: 600, getComputedStyle: () => ({}),
    performance: { now: () => now },
    setInterval(fn, ms) { poll = fn; interval = ms; }
  });
  return {
    button, video, player, location, reports, requests,
    tick(n = 1) { for (let i = 0; i < n; i++) { now += interval; poll(); } },
    measure() {
      let point;
      receive({ kind: 'measure', job: requests.at(-1).job }, { id: runtime.id }, value => { point = value; });
      return point;
    },
    async finish(result) {
      reply(result);
      // Drain the response and its finally handler before advancing the virtual clock.
      await new Promise(setImmediate);
    },
    click() { listeners.get('click')({ isTrusted: true, composedPath: () => [button, player] }); }
  };
}

const cancelled = { status: 'changed', retryable: true };

test('home to watch, then leave the page while a request is pending', async () => {
  const p = page('/');
  p.tick();
  assert.equal(p.requests.length, 0);
  p.location.href = 'https://www.youtube.com/watch?v=one';
  p.tick();
  assert.equal(p.requests[0].videoId, 'one');
  assert.ok(p.measure());
  p.location.href = 'https://www.youtube.com/';
  assert.equal(p.measure(), null);
  await p.finish(cancelled);
  p.tick(6);
  assert.equal(p.requests.length, 1);
  assert.equal(p.reports.length, 0);
});

test('switching videos invalidates the old job and allows a new one', async () => {
  const p = page();
  p.location.search = '?v=two';
  assert.equal(p.measure(), null);
  await p.finish(cancelled);
  p.tick();
  assert.deepEqual(p.requests.map(m => m.videoId), ['one', 'two']);
  assert.ok(p.measure());
});

test('leaving watch cancels an already scheduled retry, even on return', async () => {
  const p = page();
  await p.finish(cancelled);
  const watch = p.location.href;
  p.location.href = 'https://www.youtube.com/';
  p.tick();
  p.location.href = watch;
  p.tick(5);
  assert.equal(p.requests.length, 1);
});

for (const status of ['changed', 'unavailable']) {
  test('one delayed retry after explicit pre-input failure: ' + status, async () => {
    const p = page();
    await p.finish({ status, retryable: true });
    p.tick(2); // 700 ms, before the 750 ms retry delay.
    assert.equal(p.requests.length, 1);
    p.tick();
    assert.equal(p.requests.length, 2);
    assert.notEqual(p.requests[0].job, p.requests[1].job);
    await p.finish(cancelled);
    p.tick(6);
    assert.equal(p.requests.length, 2);
  });
}

test('playlist URL change cancels stale coordinates but permits a fresh check for the same video', async () => {
  const p = page();
  p.location.searchParams.set('list', 'mix');
  assert.equal(p.measure(), null);
  await p.finish(cancelled);
  p.tick(3);
  assert.equal(p.requests.length, 2);
  assert.ok(p.measure());
  await p.finish({ status: 'sent' });
  p.location.searchParams.set('index', '1');
  p.tick(6);
  assert.equal(p.requests.length, 2);
});

for (const [name, result] of [
  ['sent', { status: 'sent', retryable: true }],
  ['partial input', { status: 'changed', retryable: false }],
  ['no retry flag', { status: 'unavailable' }],
  ['unknown status', { status: 'unknown', retryable: true }],
  ['missing response', undefined],
  ['lost connection', new Error('disconnected')]
]) {
  test('no repeat after ' + name, async () => {
    const p = page();
    await p.finish(result);
    p.tick(6);
    assert.equal(p.requests.length, 1);
  });
}

for (const [name, change] of [
  ['manual click', p => p.click()],
  ['disabled button', p => { p.button.disabled = true; }],
  ['media replacement', p => { p.video.currentSrc = 'blob:other'; }],
  ['paused playback', p => { p.video.paused = true; }]
]) {
  test('cancel retry after ' + name, async () => {
    const p = page();
    await p.finish(cancelled);
    change(p);
    p.tick(6);
    assert.equal(p.requests.length, 1);
  });
}

test('ignore normal content and countdown, then request only the available button', () => {
  const p = page('/');
  p.location.href = 'https://www.youtube.com/watch?v=one';
  p.player.ad = false;
  p.tick();
  p.player.ad = true;
  p.button.innerText = '5 秒后跳过';
  p.tick();
  assert.equal(p.requests.length, 0);
  p.button.innerText = '跳过';
  p.tick(5);
  assert.equal(p.requests.length, 1);
  assert.equal(p.requests[0].kind, 'activate');
});
